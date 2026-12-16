/**
 * Build the static landscape layers for the night view (Milestone 1):
 *   data/build/rail-lines.json  main rail lines, merged into long chains, with tunnel/bridge flags
 *   data/build/water.json       lakes, reservoirs and large rivers as polygons (with islands as holes)
 *
 * Coordinates are delta-encoded micro-degrees (see packages/shared/src/codec.ts).
 * Usage: node pipeline/src/build/landscape.ts [osm.pbf] [outDir]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodeCoords as encode } from '@ls/shared';
import { assembleRings, ringAreaKm2, simplify, type LonLat } from '../lib/geometry.ts';
import { readNodeCoords, readRelations, readWays, type OsmWay } from '../lib/osmpbf.ts';

const pbf = process.argv[2] ?? 'data/raw/switzerland-latest.osm.pbf';
const outDir = process.argv[3] ?? 'data/build';

const RAIL = new Set(['rail', 'narrow_gauge', 'light_rail']);
const SKIP_SERVICE = new Set(['yard', 'siding', 'spur', 'crossover']);
const SKIP_USAGE = new Set(['industrial', 'military', 'test']);
const WATER = new Set(['lake', 'reservoir', 'river', 'oxbow', 'lagoon', undefined]);
const MIN_WATER_KM2 = 0.15;

const isMainRail = (t: Record<string, string>) =>
  RAIL.has(t.railway ?? '') && !SKIP_SERVICE.has(t.service ?? '') && !SKIP_USAGE.has(t.usage ?? '');
const isWater = (t: Record<string, string>) =>
  (t.natural === 'water' || t.landuse === 'reservoir') && WATER.has(t.water);

/** Line style: 0 = open air, 1 = tunnel, 2 = bridge. */
const kindOf = (t: Record<string, string>) =>
  t.tunnel && t.tunnel !== 'no' ? 1 : t.bridge && t.bridge !== 'no' ? 2 : 0;

const t0 = Date.now();
const log = (msg: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(3)} s] ${msg}`);

// Pass 1: water multipolygon relations (they only reference their ways by id).
const waterRelations = [...readRelations(pbf, (t) => t.type === 'multipolygon' && isWater(t))];
const memberWayIds = new Set(waterRelations.flatMap((r) => r.members.filter((m) => m.type === 'way').map((m) => m.ref)));
log(`${waterRelations.length} water relations, ${memberWayIds.size} member ways`);

// Pass 2: rail ways, closed water ways and the member ways of the relations.
const rails: OsmWay[] = [];
const waterWays: OsmWay[] = [];
const memberWays = new Map<number, number[]>();
for (const w of readWays(pbf, (t, id) => isMainRail(t) || isWater(t) || memberWayIds.has(id))) {
  if (memberWayIds.has(w.id)) memberWays.set(w.id, w.refs);
  if (isMainRail(w.tags)) rails.push(w);
  else if (isWater(w.tags) && w.refs.length > 3 && w.refs[0] === w.refs[w.refs.length - 1]) waterWays.push(w);
}
log(`${rails.length} main rail ways, ${waterWays.length} closed water ways`);

// Pass 3: coordinates of every node we need.
const wanted = new Set<number>();
for (const w of [...rails, ...waterWays]) for (const r of w.refs) wanted.add(r);
for (const refs of memberWays.values()) for (const r of refs) wanted.add(r);
const coords = readNodeCoords(pbf, wanted);
log(`${coords.size} node coordinates`);
const toLonLat = (refs: number[]): LonLat[] => refs.map((r) => coords.get(r)).filter((c): c is LonLat => !!c);

// ---- Rail: merge ways into chains ----
// Two ways are joined where exactly two way-ends meet at a node and both have the same kind.
// This turns ~30,000 short OSM ways into far fewer long lines, which renders faster.
const endpointUses = new Map<number, OsmWay[]>();
for (const w of rails) for (const n of [w.refs[0]!, w.refs[w.refs.length - 1]!]) {
  endpointUses.set(n, [...(endpointUses.get(n) ?? []), w]);
}
const used = new Set<OsmWay>();
const chains: { kind: number; refs: number[] }[] = [];
for (const start of rails) {
  if (used.has(start)) continue;
  used.add(start);
  const kind = kindOf(start.tags);
  let refs = start.refs.slice();
  // Extend at the end, then flip and extend at the other end.
  for (let side = 0; side < 2; side++) {
    for (;;) {
      const end = refs[refs.length - 1]!;
      const uses = endpointUses.get(end) ?? [];
      if (uses.length !== 2) break;
      const next = uses.find((w) => !used.has(w) && kindOf(w.tags) === kind);
      if (!next) break;
      used.add(next);
      refs = refs.concat(next.refs[0] === end ? next.refs.slice(1) : next.refs.slice().reverse().slice(1));
    }
    refs.reverse();
  }
  chains.push({ kind, refs });
}

const lines = chains
  .map((c) => ({ k: c.kind, c: encode(simplify(toLonLat(c.refs), 3)) }))
  .filter((l) => l.c.length >= 4);
log(`${lines.length} rail chains`);

// ---- Water ----
interface Poly { name: string; areaKm2: number; outer: LonLat[]; holes: LonLat[][] }
const polys: Poly[] = [];
let unclosedTotal = 0;
for (const r of waterRelations) {
  const ringsOf = (role: string) => {
    const segs = r.members.filter((m) => m.type === 'way' && (m.role || 'outer') === role).map((m) => memberWays.get(m.ref) ?? []);
    const { rings, unclosed } = assembleRings(segs);
    unclosedTotal += unclosed;
    return rings.map(toLonLat);
  };
  const outers = ringsOf('outer');
  const inners = ringsOf('inner');
  for (const outer of outers) {
    // Holes are attached to every outer ring; the renderer ignores holes outside an outer ring.
    polys.push({ name: r.tags.name ?? '', areaKm2: ringAreaKm2(outer), outer, holes: outers.length === 1 ? inners : [] });
  }
}
for (const w of waterWays) {
  const ring = toLonLat(w.refs);
  polys.push({ name: w.tags.name ?? '', areaKm2: ringAreaKm2(ring), outer: ring, holes: [] });
}
const water = polys
  .filter((p) => p.areaKm2 >= MIN_WATER_KM2)
  .sort((a, b) => b.areaKm2 - a.areaKm2)
  .map((p) => ({
    n: p.name,
    a: Math.round(p.areaKm2 * 10) / 10,
    o: encode(simplify(p.outer, 12)),
    h: p.holes.filter((h) => ringAreaKm2(h) > 0.01).map((h) => encode(simplify(h, 12))),
  }));
log(`${water.length} water polygons ≥ ${MIN_WATER_KM2} km² (${unclosedTotal} relation rings could not be closed)`);
log(`largest: ${water.slice(0, 12).map((w) => `${w.n || '?'} ${w.a}`).join(', ')}`);

mkdirSync(outDir, { recursive: true });
const railJson = JSON.stringify({ v: 1, scale: 1e6, lines });
const waterJson = JSON.stringify({ v: 1, scale: 1e6, water });
writeFileSync(join(outDir, 'rail-lines.json'), railJson);
writeFileSync(join(outDir, 'water.json'), waterJson);
log(`wrote rail-lines.json ${(railJson.length / 1e6).toFixed(2)} MB, water.json ${(waterJson.length / 1e6).toFixed(2)} MB`);
