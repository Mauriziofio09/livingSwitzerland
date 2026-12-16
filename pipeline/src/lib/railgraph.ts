/**
 * The rail network as a graph: OSM nodes are graph nodes, each pair of consecutive nodes in a way is an edge.
 * Edges carry length, a cost factor (yards and sidings are allowed but more "expensive", so trains prefer
 * main tracks), tunnel/bridge flags and the track gauge(s).
 */
import { haversine } from '@ls/shared';
import type { OsmWay } from './osmpbf.ts';

export const EDGE_TUNNEL = 1;
export const EDGE_BRIDGE = 2;

export interface RailGraph {
  lon: Float64Array;
  lat: Float64Array;
  osmId: Float64Array;
  /** For every node: ids of the edges touching it. */
  adj: number[][];
  /** Edge endpoints (node indices), length in metres, cost factor, flags, gauges in mm (empty = unknown). */
  ea: Int32Array;
  eb: Int32Array;
  len: Float64Array;
  costFactor: Float32Array;
  flags: Uint8Array;
  gauges: number[][];
  /** Grid index for "nodes near a point" (cell size in degrees). */
  grid: Map<string, number[]>;
  cell: number;
}

/** Track cost factors: trains may use station and yard tracks, but prefer the main line. */
export function costFactorOf(tags: Record<string, string>): number {
  let f = 1;
  if (tags.service === 'yard') f = 4;
  else if (tags.service === 'spur') f = 2;
  else if (tags.service === 'siding') f = 1.3;
  else if (tags.service === 'crossover') f = 1.2;
  if (tags.usage === 'industrial' || tags.usage === 'military') f = Math.max(f, 3);
  return f;
}

/** "1000;1435" → [1000, 1435]; missing → [] (compatible with everything). */
export function parseGauge(tag: string | undefined): number[] {
  return (tag ?? '').split(';').map((g) => parseInt(g, 10)).filter((g) => Number.isFinite(g));
}

export function buildRailGraph(ways: readonly OsmWay[], coords: Map<number, [number, number]>): RailGraph {
  const index = new Map<number, number>();
  const lon: number[] = [], lat: number[] = [], osm: number[] = [];
  const nodeOf = (id: number) => {
    let i = index.get(id);
    if (i === undefined) {
      const c = coords.get(id)!;
      i = lon.length;
      index.set(id, i);
      lon.push(c[0]); lat.push(c[1]); osm.push(id);
    }
    return i;
  };
  const ea: number[] = [], eb: number[] = [], len: number[] = [], cf: number[] = [], fl: number[] = [];
  const gauges: number[][] = [];
  for (const w of ways) {
    const f = costFactorOf(w.tags);
    const flag = (w.tags.tunnel && w.tags.tunnel !== 'no' ? EDGE_TUNNEL : 0) | (w.tags.bridge && w.tags.bridge !== 'no' ? EDGE_BRIDGE : 0);
    const g = parseGauge(w.tags.gauge);
    for (let k = 1; k < w.refs.length; k++) {
      const a = w.refs[k - 1]!, b = w.refs[k]!;
      if (a === b || !coords.has(a) || !coords.has(b)) continue;
      const ia = nodeOf(a), ib = nodeOf(b);
      ea.push(ia); eb.push(ib);
      len.push(haversine(coords.get(a)!, coords.get(b)!));
      cf.push(f); fl.push(flag); gauges.push(g);
    }
  }
  const adj: number[][] = Array.from({ length: lon.length }, () => []);
  for (let e = 0; e < ea.length; e++) { adj[ea[e]!]!.push(e); adj[eb[e]!]!.push(e); }
  const cell = 0.002;
  const grid = new Map<string, number[]>();
  for (let i = 0; i < lon.length; i++) {
    const key = `${Math.floor(lon[i]! / cell)},${Math.floor(lat[i]! / cell)}`;
    (grid.get(key) ?? grid.set(key, []).get(key)!).push(i);
  }
  return {
    lon: Float64Array.from(lon), lat: Float64Array.from(lat), osmId: Float64Array.from(osm), adj,
    ea: Int32Array.from(ea), eb: Int32Array.from(eb), len: Float64Array.from(len),
    costFactor: Float32Array.from(cf), flags: Uint8Array.from(fl), gauges, grid, cell,
  };
}

export const edgeFitsGauge = (g: RailGraph, e: number, gauge: number) => g.gauges[e]!.length === 0 || g.gauges[e]!.includes(gauge);

/** Graph nodes within `radius` metres of a point that touch an edge of the given gauge, nearest first. */
export function nodesNear(g: RailGraph, lon: number, lat: number, radius: number, gauge?: number): { node: number; dist: number }[] {
  const out: { node: number; dist: number }[] = [];
  const cx = Math.floor(lon / g.cell), cy = Math.floor(lat / g.cell);
  const r = Math.ceil(radius / 111_000 / g.cell / Math.cos((lat * Math.PI) / 180)) + 1;
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
    for (const n of g.grid.get(`${cx + dx},${cy + dy}`) ?? []) {
      const d = haversine([lon, lat], [g.lon[n]!, g.lat[n]!]);
      if (d > radius) continue;
      if (gauge !== undefined && !g.adj[n]!.some((e) => edgeFitsGauge(g, e, gauge))) continue;
      out.push({ node: n, dist: d });
    }
  }
  return out.sort((a, b) => a.dist - b.dist);
}
