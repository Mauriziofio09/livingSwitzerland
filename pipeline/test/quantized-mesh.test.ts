import { expect, it } from 'vitest';
import { decodeQuantizedMesh, MeshSampler } from '../src/lib/quantized-mesh.ts';
import { tileOf } from '../src/lib/terrain.ts';

/** Build a tiny tile: two triangles covering the square, heights 100 (west) → 200 (east). */
function tinyTile(): Uint8Array {
  const u = [0, 32767, 32767, 0], v = [0, 0, 32767, 32767], h = [0, 32767, 32767, 0];
  const idx = [0, 1, 2, 0, 2, 3];
  const bytes: number[] = [];
  const header = new DataView(new ArrayBuffer(88));
  header.setFloat32(24, 100, true); header.setFloat32(28, 200, true);
  bytes.push(...new Uint8Array(header.buffer));
  const u32 = (n: number) => { const d = new DataView(new ArrayBuffer(4)); d.setUint32(0, n, true); bytes.push(...new Uint8Array(d.buffer)); };
  const u16 = (n: number) => bytes.push(n & 0xff, n >> 8);
  u32(4);
  for (const arr of [u, v, h]) { let prev = 0; for (const x of arr) { const d = x - prev; u16(((d << 1) ^ (d >> 31)) & 0xffff); prev = x; } }
  u32(2);
  let highest = 0;
  for (const i of idx) { u16(highest - i); if (i === highest) highest++; }
  for (let e = 0; e < 4; e++) u32(0);
  return Uint8Array.from(bytes);
}

it('decodes a quantized-mesh tile and interpolates heights', () => {
  const mesh = decodeQuantizedMesh(tinyTile());
  expect([...mesh.indices]).toEqual([0, 1, 2, 0, 2, 3]);
  const s = new MeshSampler(mesh);
  expect(s.heightAt(0, 100)).toBeCloseTo(100, 1);
  expect(s.heightAt(16383, 20000)).toBeCloseTo(150, 0);
  expect(s.heightAt(32767, 5)).toBeCloseTo(200, 1);
});

it('computes geographic TMS tile indices', () => {
  expect(tileOf(8.2, 46.8, 8)).toMatchObject({ x: 267, y: 194 });
});
