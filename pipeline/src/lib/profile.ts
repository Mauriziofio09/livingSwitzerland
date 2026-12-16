/**
 * Height profile along a shape.
 *
 * 1. densify(): insert points so no two are more than `maxStep` metres apart. Terrain is sampled at every
 *    point, so long straight OSM segments would otherwise cut through hills.
 * 2. bridgeAndTunnelHeights(): terrain height inside a tunnel is the mountain above it, and under a bridge
 *    it is the valley floor. For every run of points inside a tunnel or on a bridge we replace the height
 *    by a straight line between the heights at the two ends (portals / abutments).
 * 3. smoothHeights(): a moving average over ±window/2 metres removes the small bumps of the terrain mesh,
 *    so trains don't shake.
 */
import { haversine } from '@ls/shared';

export interface ProfilePoint { lon: number; lat: number; /** flags of the segment that ENDS at this point */ flags: number }

export function densify(points: readonly ProfilePoint[], maxStep: number): { pts: ProfilePoint[]; dist: number[] } {
  const pts: ProfilePoint[] = [];
  const dist: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    if (i === 0) { pts.push(p); dist.push(0); continue; }
    const q = points[i - 1]!;
    const len = haversine([q.lon, q.lat], [p.lon, p.lat]);
    if (len < 0.01) continue; // duplicate point
    const n = Math.ceil(len / maxStep);
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      pts.push({ lon: q.lon + (p.lon - q.lon) * f, lat: q.lat + (p.lat - q.lat) * f, flags: p.flags });
      dist.push(total + len * f);
    }
    total += len;
  }
  return { pts, dist };
}

/**
 * Replace heights inside flagged runs (segment flag & mask) by linear interpolation between the run's ends.
 * Point i is inside a run if the segment ending at i is flagged; the run's start point is the point before
 * the first flagged segment, its end point is the end of the last flagged segment.
 */
export function bridgeAndTunnelHeights(dist: readonly number[], h: number[], flags: readonly number[], mask: number): number[] {
  const out = h.slice();
  let i = 1;
  while (i < dist.length) {
    if (!(flags[i]! & mask)) { i++; continue; }
    const start = i - 1;
    let end = i;
    while (end + 1 < dist.length && flags[end + 1]! & mask) end++;
    const h0 = h[start]!, h1 = h[end]!, d0 = dist[start]!, d1 = dist[end]!;
    for (let k = start + 1; k < end; k++) out[k] = h0 + ((h1 - h0) * (dist[k]! - d0)) / (d1 - d0 || 1);
    i = end + 1;
  }
  return out;
}

/** Moving average over a distance window (two-pointer sweep, O(n)). */
export function smoothHeights(dist: readonly number[], h: readonly number[], window: number): number[] {
  const n = h.length, out = new Array<number>(n);
  let lo = 0, hi = 0, sum = 0;
  for (let i = 0; i < n; i++) {
    while (hi < n && dist[hi]! <= dist[i]! + window / 2) sum += h[hi++]!;
    while (dist[lo]! < dist[i]! - window / 2) sum -= h[lo++]!;
    out[i] = sum / (hi - lo);
  }
  return out;
}
