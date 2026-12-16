import { expect, it } from 'vitest';
import { encodeCoords } from '../src/codec.ts';
import { decodeShape, encodeHeights, trainKind } from '../src/formats.ts';

it('round-trips a shape with heights and tunnel runs', () => {
  const s = decodeShape({ c: encodeCoords([[8, 47], [8.01, 47], [8.02, 47]]), h: encodeHeights([500.04, 510.5, 499.9]), tun: [1, 2] });
  expect(Array.from(s.h).map((x) => Math.round(x * 10) / 10)).toEqual([500, 510.5, 499.9]);
  expect(s.dist[2]).toBeCloseTo(1518, -1);
  expect([...s.tunnel]).toEqual([0, 1, 1]);
});

it('classifies trains', () => {
  expect(trainKind(103)).toBe('long');
  expect(trainKind(109)).toBe('regional');
});
