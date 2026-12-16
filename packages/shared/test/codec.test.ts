import { expect, it } from 'vitest';
import { decodeCoords, encodeCoords } from '../src/codec.ts';

it('round-trips coordinates to 1e-6 degrees', () => {
  const pts: [number, number][] = [[8.5402, 47.378217], [8.5403, 47.3783], [7.4391, 46.949]];
  const enc = encodeCoords(pts);
  expect(enc.slice(2, 4)).toEqual([100, 83]); // small deltas
  expect(decodeCoords(enc)).toEqual(pts.flat().map((v) => Math.round(v * 1e6) / 1e6));
});
