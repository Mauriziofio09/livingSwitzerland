/**
 * Compact coordinate encoding used between pipeline and browser.
 * Points are [lon, lat] in degrees, stored as integers in micro-degrees (1e-6° ≈ 0.1 m).
 * Delta encoding: the first pair is absolute, each next pair is the difference to the previous one.
 * Neighbouring points are close, so the numbers stay small and compress well.
 */
export const COORD_SCALE = 1e6;

export function encodeCoords(points: readonly (readonly [number, number])[]): number[] {
  const out: number[] = [];
  let px = 0, py = 0;
  for (const [lon, lat] of points) {
    const x = Math.round(lon * COORD_SCALE), y = Math.round(lat * COORD_SCALE);
    out.push(x - px, y - py);
    px = x; py = y;
  }
  return out;
}

/** Decode into a flat [lon0, lat0, lon1, lat1, …] array, the format Cesium's fromDegreesArray expects. */
export function decodeCoords(deltas: readonly number[]): number[] {
  const out = new Array<number>(deltas.length);
  let x = 0, y = 0;
  for (let i = 0; i < deltas.length; i += 2) {
    x += deltas[i]!; y += deltas[i + 1]!;
    out[i] = x / COORD_SCALE; out[i + 1] = y / COORD_SCALE;
  }
  return out;
}
