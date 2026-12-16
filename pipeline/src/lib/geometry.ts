/** Geometry helpers for the pipeline. Coordinates are [lon, lat] in degrees. */
export type LonLat = [number, number];

/**
 * Project to local metres around a reference latitude (equirectangular).
 * Good enough for distances of a few km, which is all simplification needs.
 */
function toMetres(p: LonLat, cosLat: number): [number, number] {
  return [p[0] * 111_320 * cosLat, p[1] * 110_540];
}

/** Distance in metres from point p to segment a–b (all already in metres). */
function distToSegment(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * Douglas–Peucker simplification: keep the point farthest from the straight line between the ends
 * if it is more than `toleranceM` away, then repeat on both halves. First and last points are always kept.
 */
export function simplify(points: LonLat[], toleranceM: number): LonLat[] {
  if (points.length <= 2) return points.slice();
  const cosLat = Math.cos((points[0]![1] * Math.PI) / 180);
  const m = points.map((p) => toMetres(p, cosLat));
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let maxD = -1, idx = -1;
    for (let k = i + 1; k < j; k++) {
      const d = distToSegment(m[k]!, m[i]!, m[j]!);
      if (d > maxD) { maxD = d; idx = k; }
    }
    if (maxD > toleranceM) { keep[idx] = 1; stack.push([i, idx], [idx, j]); }
  }
  return points.filter((_, k) => keep[k]);
}

/**
 * Join open way segments (lists of node ids) into closed rings, as needed for OSM multipolygons.
 * Repeatedly attach a segment whose first or last node touches the end of the current ring
 * (reversing it if needed) until the ring closes. Returns closed rings plus a count of leftovers
 * that could not be closed (e.g. a lake cut by the edge of the extract).
 */
export function assembleRings(segments: number[][]): { rings: number[][]; unclosed: number } {
  const rest = segments.filter((s) => s.length >= 2).map((s) => s.slice());
  const rings: number[][] = [];
  let unclosed = 0;
  while (rest.length) {
    const ring = rest.shift()!;
    let grew = true;
    while (ring[0] !== ring[ring.length - 1] && grew) {
      grew = false;
      const end = ring[ring.length - 1];
      for (let i = 0; i < rest.length; i++) {
        const s = rest[i]!;
        if (s[0] === end) ring.push(...s.slice(1));
        else if (s[s.length - 1] === end) ring.push(...s.reverse().slice(1));
        else continue;
        rest.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (ring.length >= 4 && ring[0] === ring[ring.length - 1]) rings.push(ring);
    else unclosed++;
  }
  return { rings, unclosed };
}

/** Area in km² of a closed [lon, lat] ring (shoelace formula in local metres). */
export function ringAreaKm2(ring: LonLat[]): number {
  if (ring.length < 3) return 0;
  const cosLat = Math.cos((ring[0]![1] * Math.PI) / 180);
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const p = toMetres(ring[i]!, cosLat), q = toMetres(ring[i + 1]!, cosLat);
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2 / 1e6;
}
