/**
 * Find the path a train takes between two stops on the rail graph.
 *
 * Why not plain Dijkstra on nodes? Rail tracks have switches: from track A a train can branch to B,
 * but it can never come in on A and leave "backwards" on the other branch (that would need a reversal).
 * A node-based shortest path would happily do that. So we search over DIRECTED EDGES instead:
 * a state is "standing on edge e, driving towards its end node". From there we may continue onto any edge
 * at that end node whose direction bends by at most `maxTurnDeg` (switches and curves bend a few degrees,
 * reversals bend ~180°).
 *
 * Several start and end nodes are allowed (all track nodes near the platform), each with a small
 * penalty for its distance to the platform. Edge cost = length × cost factor (sidings/yards cost more).
 */
import { edgeFitsGauge, type RailGraph } from './railgraph.ts';

export interface Candidate { node: number; dist: number }
export interface RouteResult { nodes: number[]; edges: number[]; length: number; cost: number }

/** Minimal binary heap of (cost, state) pairs. */
class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size() { return this.keys.length; }
  push(k: number, v: number) {
    const keys = this.keys, vals = this.vals;
    let i = keys.length;
    keys.push(k); vals.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p]! <= k) break;
      keys[i] = keys[p]!; vals[i] = vals[p]!; i = p;
    }
    keys[i] = k; vals[i] = v;
  }
  pop(): [number, number] {
    const keys = this.keys, vals = this.vals;
    const top: [number, number] = [keys[0]!, vals[0]!];
    const k = keys.pop()!, v = vals.pop()!;
    if (keys.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < keys.length && keys[l]! < k) m = l;
        if (r < keys.length && keys[r]! < (m === i ? k : keys[m]!)) m = r;
        if (m === i) break;
        keys[i] = keys[m]!; vals[i] = vals[m]!; i = m;
      }
      keys[i] = k; vals[i] = v;
    }
    return top;
  }
}

/** Directed edge state: 2·e + 0 drives ea→eb, 2·e + 1 drives eb→ea. */
const tail = (g: RailGraph, s: number) => (s & 1 ? g.eb[s >> 1]! : g.ea[s >> 1]!);
const head = (g: RailGraph, s: number) => (s & 1 ? g.ea[s >> 1]! : g.eb[s >> 1]!);

export function route(
  g: RailGraph, from: readonly Candidate[], to: readonly Candidate[], gauge: number,
  opts: { maxTurnDeg?: number; maxCost?: number; snapWeight?: number } = {},
): RouteResult | null {
  const cosMax = Math.cos(((opts.maxTurnDeg ?? 60) * Math.PI) / 180);
  const snapWeight = opts.snapWeight ?? 3;
  const maxCost = opts.maxCost ?? Infinity;
  const E = g.ea.length;
  const best = new Float64Array(2 * E).fill(Infinity);
  const prev = new Int32Array(2 * E).fill(-1);
  const targets = new Map(to.map((c) => [c.node, c.dist * snapWeight]));
  const heap = new MinHeap();

  // Unit direction of a directed edge in local metres (x east, y north).
  const dir = (s: number): [number, number] => {
    const a = tail(g, s), b = head(g, s);
    const x = (g.lon[b]! - g.lon[a]!) * Math.cos((g.lat[a]! * Math.PI) / 180), y = g.lat[b]! - g.lat[a]!;
    const n = Math.hypot(x, y) || 1;
    return [x / n, y / n];
  };

  for (const c of from) {
    for (const e of g.adj[c.node]!) {
      if (!edgeFitsGauge(g, e, gauge)) continue;
      const s = 2 * e + (g.ea[e] === c.node ? 0 : 1);
      const cost = c.dist * snapWeight + g.len[e]! * g.costFactor[e]!;
      if (cost < best[s]!) { best[s] = cost; heap.push(cost, s); }
    }
  }

  let bestTotal = Infinity, bestState = -1;
  while (heap.size) {
    const [cost, s] = heap.pop();
    if (cost > best[s]! || cost >= bestTotal || cost > maxCost) continue;
    const h = head(g, s);
    const t = targets.get(h);
    if (t !== undefined && cost + t < bestTotal) { bestTotal = cost + t; bestState = s; }
    const [dx, dy] = dir(s);
    for (const e of g.adj[h]!) {
      if (e === s >> 1 || !edgeFitsGauge(g, e, gauge)) continue;
      const ns = 2 * e + (g.ea[e] === h ? 0 : 1);
      const [nx, ny] = dir(ns);
      if (dx * nx + dy * ny < cosMax) continue; // too sharp: would be a reversal
      const nc = cost + g.len[e]! * g.costFactor[e]!;
      if (nc < best[ns]!) { best[ns] = nc; prev[ns] = s; heap.push(nc, ns); }
    }
  }
  if (bestState < 0) return null;

  const edges: number[] = [];
  for (let s = bestState; s >= 0; s = prev[s]!) edges.push(s);
  edges.reverse();
  const nodes = [tail(g, edges[0]!), ...edges.map((s) => head(g, s))];
  const length = edges.reduce((sum, s) => sum + g.len[s >> 1]!, 0);
  return { nodes, edges: edges.map((s) => s >> 1), length, cost: bestTotal };
}
