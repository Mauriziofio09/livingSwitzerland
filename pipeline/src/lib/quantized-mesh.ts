/**
 * Decoder for Cesium "quantized-mesh-1.0" terrain tiles (what swisstopo serves).
 *
 * Layout: 88-byte header (centre, min/max height, bounding sphere, horizon point), then
 *   vertexCount, then three arrays u, v, height of uint16 values, each zigzag + delta encoded
 *   (every value is the difference to the previous one, with sign folded into the lowest bit),
 *   then triangle indices compressed with "high-water mark" encoding, then edge lists and extensions.
 * u and v run 0…32767 across the tile from west→east and south→north; height 0…32767 maps to
 * minHeight…maxHeight.
 */
export interface QuantizedMesh {
  minHeight: number;
  maxHeight: number;
  u: Uint16Array;
  v: Uint16Array;
  height: Uint16Array;
  indices: Uint32Array;
  /** Parsed "metadata" extension (availability of child tiles), if present. */
  metadata?: { available?: { startX: number; startY: number; endX: number; endY: number }[][] };
}

const zigzag = (n: number) => (n >> 1) ^ -(n & 1);

export function decodeQuantizedMesh(buf: Uint8Array): QuantizedMesh {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let o = 24;
  const minHeight = view.getFloat32(o, true), maxHeight = view.getFloat32(o + 4, true);
  o = 88;
  const n = view.getUint32(o, true);
  o += 4;
  const read = () => {
    const out = new Uint16Array(n);
    let value = 0;
    for (let i = 0; i < n; i++, o += 2) { value += zigzag(view.getUint16(o, true)); out[i] = value; }
    return out;
  };
  const u = read(), v = read(), height = read();

  const wide = n > 65536;
  const size = wide ? 4 : 2;
  if (o % size) o += size - (o % size);
  const triangleCount = view.getUint32(o, true);
  o += 4;
  // High-water mark: each index is "highest index so far − code"; a code of 0 introduces a new vertex.
  const indices = new Uint32Array(triangleCount * 3);
  let highest = 0;
  for (let i = 0; i < indices.length; i++, o += size) {
    const code = wide ? view.getUint32(o, true) : view.getUint16(o, true);
    indices[i] = highest - code;
    if (code === 0) highest++;
  }
  for (let e = 0; e < 4; e++) { // west, south, east, north edge vertex lists (not needed here)
    const count = view.getUint32(o, true);
    o += 4 + count * size;
  }
  const mesh: QuantizedMesh = { minHeight, maxHeight, u, v, height, indices };
  while (o + 5 <= buf.length) {
    const id = view.getUint8(o), len = view.getUint32(o + 1, true);
    if (id === 4) {
      const jsonLen = view.getUint32(o + 5, true);
      mesh.metadata = JSON.parse(new TextDecoder().decode(buf.subarray(o + 9, o + 9 + jsonLen)));
    }
    o += 5 + len;
  }
  return mesh;
}

/**
 * Height at (u, v) in tile units (0…32767), by finding the triangle that contains the point and
 * interpolating its three corner heights with barycentric weights. Uses a coarse grid of triangle
 * buckets so we don't test every triangle for every point.
 */
export class MeshSampler {
  private readonly buckets: number[][];
  private readonly mesh: QuantizedMesh;
  private static readonly G = 32;
  constructor(mesh: QuantizedMesh) {
    this.mesh = mesh;
    const G = MeshSampler.G;
    this.buckets = Array.from({ length: G * G }, () => []);
    const { u, v, indices } = mesh;
    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t]!, b = indices[t + 1]!, c = indices[t + 2]!;
      const x0 = Math.min(u[a]!, u[b]!, u[c]!), x1 = Math.max(u[a]!, u[b]!, u[c]!);
      const y0 = Math.min(v[a]!, v[b]!, v[c]!), y1 = Math.max(v[a]!, v[b]!, v[c]!);
      const cell = (x: number) => Math.min(G - 1, Math.floor((x / 32768) * G));
      for (let gy = cell(y0); gy <= cell(y1); gy++) for (let gx = cell(x0); gx <= cell(x1); gx++) this.buckets[gy * G + gx]!.push(t);
    }
  }

  heightAt(px: number, py: number): number {
    const G = MeshSampler.G;
    const { u, v, height, indices, minHeight, maxHeight } = this.mesh;
    const cell = (x: number) => Math.min(G - 1, Math.max(0, Math.floor((x / 32768) * G)));
    for (const t of this.buckets[cell(py) * G + cell(px)]!) {
      const a = indices[t]!, b = indices[t + 1]!, c = indices[t + 2]!;
      const det = (v[b]! - v[c]!) * (u[a]! - u[c]!) + (u[c]! - u[b]!) * (v[a]! - v[c]!);
      if (det === 0) continue;
      const wa = ((v[b]! - v[c]!) * (px - u[c]!) + (u[c]! - u[b]!) * (py - v[c]!)) / det;
      const wb = ((v[c]! - v[a]!) * (px - u[c]!) + (u[a]! - u[c]!) * (py - v[c]!)) / det;
      const wc = 1 - wa - wb;
      const eps = -1e-6;
      if (wa < eps || wb < eps || wc < eps) continue;
      const q = wa * height[a]! + wb * height[b]! + wc * height[c]!;
      return minHeight + (q / 32767) * (maxHeight - minHeight);
    }
    return NaN;
  }
}
