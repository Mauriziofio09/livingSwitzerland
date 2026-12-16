/**
 * Minimal reader for OpenStreetMap .osm.pbf files (no external library).
 *
 * File layout: repeated [4-byte length][BlobHeader][Blob]. A Blob is usually zlib-compressed and contains
 * a PrimitiveBlock: a string table plus groups of nodes, ways or relations. Tags are stored as indexes
 * into the string table; coordinates and ids are delta-encoded (each value = previous + difference).
 */
import { openSync, readSync, closeSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { packed, ProtoReader, text } from '@ls/shared';

export interface OsmWay { id: number; refs: number[]; tags: Record<string, string> }
export interface OsmMember { type: 'node' | 'way' | 'relation'; ref: number; role: string }
export interface OsmRelation { id: number; members: OsmMember[]; tags: Record<string, string> }

/** Iterate over the decompressed PrimitiveBlocks of a file. */
function* blocks(path: string): Generator<Uint8Array> {
  const fd = openSync(path, 'r');
  try {
    const lenBuf = Buffer.alloc(4);
    let pos = 0;
    while (readSync(fd, lenBuf, 0, 4, pos) === 4) {
      pos += 4;
      const headerLen = lenBuf.readUInt32BE(0);
      const header = Buffer.alloc(headerLen);
      readSync(fd, header, 0, headerLen, pos);
      pos += headerLen;
      let type = '', dataSize = 0;
      const h = new ProtoReader(header);
      while (!h.done) {
        const f = h.next();
        if (f.field === 1 && f.v.wire === 2) type = text(f.v.bytes);
        if (f.field === 3 && f.v.wire === 0) dataSize = f.v.value;
      }
      const blob = Buffer.alloc(dataSize);
      readSync(fd, blob, 0, dataSize, pos);
      pos += dataSize;
      if (type !== 'OSMData') continue;
      const b = new ProtoReader(blob);
      while (!b.done) {
        const f = b.next();
        if (f.field === 1 && f.v.wire === 2) yield f.v.bytes; // raw
        if (f.field === 3 && f.v.wire === 2) yield inflateSync(f.v.bytes); // zlib
      }
    }
  } finally {
    closeSync(fd);
  }
}

interface Block { strings: string[]; groups: Uint8Array[]; granularity: number; latOffset: number; lonOffset: number }

function parseBlock(data: Uint8Array): Block {
  const r = new ProtoReader(data);
  const blk: Block = { strings: [], groups: [], granularity: 100, latOffset: 0, lonOffset: 0 };
  while (!r.done) {
    const f = r.next();
    if (f.field === 1 && f.v.wire === 2) {
      const st = new ProtoReader(f.v.bytes);
      while (!st.done) { const s = st.next(); if (s.v.wire === 2) blk.strings.push(text(s.v.bytes)); }
    } else if (f.field === 2 && f.v.wire === 2) blk.groups.push(f.v.bytes);
    else if (f.field === 17 && f.v.wire === 0) blk.granularity = f.v.value;
    else if (f.field === 19 && f.v.wire === 0) blk.latOffset = f.v.value;
    else if (f.field === 20 && f.v.wire === 0) blk.lonOffset = f.v.value;
  }
  return blk;
}

/** All ways for which `keep(tags)` returns true. */
export function* readWays(path: string, keep: (tags: Record<string, string>, id: number) => boolean): Generator<OsmWay> {
  for (const data of blocks(path)) {
    const blk = parseBlock(data);
    for (const g of blk.groups) {
      const gr = new ProtoReader(g);
      while (!gr.done) {
        const gf = gr.next();
        if (gf.field !== 3 || gf.v.wire !== 2) continue; // 3 = Way
        const w = new ProtoReader(gf.v.bytes);
        let id = 0, keys: number[] = [], vals: number[] = [], refs: number[] = [];
        while (!w.done) {
          const f = w.next();
          if (f.field === 1 && f.v.wire === 0) id = f.v.value;
          else if (f.v.wire === 2 && f.field === 2) keys = packed(f.v.bytes);
          else if (f.v.wire === 2 && f.field === 3) vals = packed(f.v.bytes);
          else if (f.v.wire === 2 && f.field === 8) refs = packed(f.v.bytes, true);
        }
        const tags: Record<string, string> = {};
        keys.forEach((k, i) => { tags[blk.strings[k]!] = blk.strings[vals[i]!]!; });
        if (!keep(tags, id)) continue;
        for (let i = 1; i < refs.length; i++) refs[i]! += refs[i - 1]!; // undo delta encoding
        yield { id, refs, tags };
      }
    }
  }
}

/** Coordinates of the wanted node ids (dense nodes only, which is what Geofabrik uses). */
export function readNodeCoords(path: string, wanted: Set<number>): Map<number, [lon: number, lat: number]> {
  const out = new Map<number, [number, number]>();
  for (const data of blocks(path)) {
    const blk = parseBlock(data);
    for (const g of blk.groups) {
      const gr = new ProtoReader(g);
      while (!gr.done) {
        const gf = gr.next();
        if (gf.field !== 2 || gf.v.wire !== 2) continue; // 2 = DenseNodes
        const d = new ProtoReader(gf.v.bytes);
        let ids: number[] = [], lats: number[] = [], lons: number[] = [];
        while (!d.done) {
          const f = d.next();
          if (f.v.wire !== 2) continue;
          if (f.field === 1) ids = packed(f.v.bytes, true);
          else if (f.field === 8) lats = packed(f.v.bytes, true);
          else if (f.field === 9) lons = packed(f.v.bytes, true);
        }
        let id = 0, lat = 0, lon = 0;
        for (let i = 0; i < ids.length; i++) {
          id += ids[i]!; lat += lats[i]!; lon += lons[i]!;
          if (wanted.has(id)) {
            out.set(id, [1e-9 * (blk.lonOffset + blk.granularity * lon), 1e-9 * (blk.latOffset + blk.granularity * lat)]);
          }
        }
      }
    }
  }
  return out;
}

const MEMBER_TYPES = ['node', 'way', 'relation'] as const;

/** All relations for which `keep(tags)` returns true (e.g. multipolygon lakes). */
export function* readRelations(path: string, keep: (tags: Record<string, string>) => boolean): Generator<OsmRelation> {
  for (const data of blocks(path)) {
    const blk = parseBlock(data);
    for (const g of blk.groups) {
      const gr = new ProtoReader(g);
      while (!gr.done) {
        const gf = gr.next();
        if (gf.field !== 4 || gf.v.wire !== 2) continue; // 4 = Relation
        const r = new ProtoReader(gf.v.bytes);
        let id = 0, keys: number[] = [], vals: number[] = [], roles: number[] = [], memids: number[] = [], types: number[] = [];
        while (!r.done) {
          const f = r.next();
          if (f.field === 1 && f.v.wire === 0) id = f.v.value;
          else if (f.v.wire !== 2) continue;
          else if (f.field === 2) keys = packed(f.v.bytes);
          else if (f.field === 3) vals = packed(f.v.bytes);
          else if (f.field === 8) roles = packed(f.v.bytes);
          else if (f.field === 9) memids = packed(f.v.bytes, true);
          else if (f.field === 10) types = packed(f.v.bytes);
        }
        const tags: Record<string, string> = {};
        keys.forEach((k, i) => { tags[blk.strings[k]!] = blk.strings[vals[i]!]!; });
        if (!keep(tags)) continue;
        let ref = 0;
        const members = memids.map((d, i) => {
          ref += d; // member ids are delta-encoded too
          return { type: MEMBER_TYPES[types[i] ?? 0] ?? 'node', ref, role: blk.strings[roles[i]!] ?? '' };
        });
        yield { id, members, tags };
      }
    }
  }
}
