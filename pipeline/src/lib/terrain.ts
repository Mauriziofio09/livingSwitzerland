/**
 * Sample swisstopo terrain heights along tracks, from the same tiles Cesium draws.
 *
 * Fair use: every tile is downloaded once and cached on disk (data/cache/terrain), requests are sequential
 * with our User-Agent, 429 → back off (politeFetch). Before a tile is requested, its availability is read
 * from the "metadata" extension of its level-10 ancestor; tiles that are not listed are never requested.
 * A 403 for a tile that IS listed stops the run (decision recorded in docs/data.md).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ForbiddenError, politeFetch } from './http.ts';
import { decodeQuantizedMesh, MeshSampler, type QuantizedMesh } from './quantized-mesh.ts';

export const TERRAIN_BASE = 'https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1/';

/** Geographic TMS tiling (EPSG:4326): level z has 2^(z+1) × 2^z tiles, y counts from the south. */
export function tileOf(lon: number, lat: number, z: number): { x: number; y: number; west: number; south: number; size: number } {
  const size = 180 / 2 ** z;
  const x = Math.floor((lon + 180) / size), y = Math.floor((lat + 90) / size);
  return { x, y, west: x * size - 180, south: y * size - 90, size };
}

export class TerrainSampler {
  private readonly meshes = new Map<string, MeshSampler | null>();
  private readonly metadata = new Map<string, QuantizedMesh['metadata'] | null>();
  private tilesTemplate = '';
  private version = '';
  downloads = 0;
  private readonly opts: { userAgent: string; cacheDir: string; zoom: number; metadataLevel?: number };

  constructor(opts: { userAgent: string; cacheDir: string; zoom: number; metadataLevel?: number }) {
    this.opts = opts;
  }

  async init(): Promise<void> {
    const res = await politeFetch(`${TERRAIN_BASE}layer.json`, { userAgent: this.opts.userAgent });
    const layer = (await res.json()) as { tiles: string[]; version: string };
    this.tilesTemplate = layer.tiles[0]!;
    this.version = layer.version;
  }

  private async fetchTile(z: number, x: number, y: number): Promise<Uint8Array | null> {
    const file = join(this.opts.cacheDir, this.tilesTemplate.split('/')[0]!, `${z}/${x}/${y}.terrain`);
    if (existsSync(file)) return new Uint8Array(readFileSync(file));
    const url = TERRAIN_BASE + this.tilesTemplate.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`).replace('{version}', this.version);
    const res = await politeFetch(url, {
      userAgent: this.opts.userAgent,
      headers: { Accept: 'application/vnd.quantized-mesh;extensions=octvertexnormals-metadata,application/octet-stream;q=0.9' },
    });
    if (!res.ok) throw new Error(`Terrain tile ${z}/${x}/${y}: HTTP ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, buf);
    this.downloads++;
    return buf;
  }

  /** Is tile (z, x, y) listed as available in its level-10 ancestor's metadata? */
  private async isAvailable(z: number, x: number, y: number): Promise<boolean> {
    const L = this.opts.metadataLevel ?? 10;
    if (z <= L) return true;
    const shift = 2 ** (z - L);
    const ax = Math.floor(x / shift), ay = Math.floor(y / shift);
    const key = `${ax}/${ay}`;
    if (!this.metadata.has(key)) {
      const buf = await this.fetchTile(L, ax, ay);
      this.metadata.set(key, buf ? decodeQuantizedMesh(buf).metadata ?? null : null);
    }
    const ranges = this.metadata.get(key)?.available?.[z - L - 1] ?? [];
    return ranges.some((r) => x >= r.startX && x <= r.endX && y >= r.startY && y <= r.endY);
  }

  private async sampler(z: number, x: number, y: number): Promise<MeshSampler | null> {
    const key = `${z}/${x}/${y}`;
    if (!this.meshes.has(key)) {
      let s: MeshSampler | null = null;
      if (await this.isAvailable(z, x, y)) {
        try {
          const buf = await this.fetchTile(z, x, y);
          s = buf ? new MeshSampler(decodeQuantizedMesh(buf)) : null;
        } catch (e) {
          if (e instanceof ForbiddenError) throw new ForbiddenError(`403 for tile ${key}, which is listed as available: stopping.`);
          throw e;
        }
      }
      this.meshes.set(key, s);
    }
    return this.meshes.get(key)!;
  }

  /** Terrain height (m above ellipsoid) at a point, from the fixed zoom level; falls back to coarser levels. */
  async height(lon: number, lat: number): Promise<number> {
    for (let z = this.opts.zoom; z >= 8; z--) {
      const t = tileOf(lon, lat, z);
      const s = await this.sampler(z, t.x, t.y);
      if (!s) continue;
      const h = s.heightAt(((lon - t.west) / t.size) * 32767, ((lat - t.south) / t.size) * 32767);
      if (Number.isFinite(h)) return h;
    }
    return NaN;
  }
}
