import { describe, expect, it } from 'vitest';
import { assembleRings, ringAreaKm2, simplify, type LonLat } from '../src/lib/geometry.ts';

describe('simplify', () => {
  it('drops points that are almost on a straight line, keeps real corners', () => {
    const line: LonLat[] = [[8, 47], [8.001, 47.000001], [8.002, 47], [8.002, 47.01]];
    expect(simplify(line, 5)).toEqual([[8, 47], [8.002, 47], [8.002, 47.01]]);
  });
});

describe('assembleRings', () => {
  it('joins segments in any direction into a closed ring', () => {
    const { rings, unclosed } = assembleRings([[1, 2, 3], [1, 5, 4], [3, 4]]);
    expect(unclosed).toBe(0);
    expect(rings).toHaveLength(1);
    expect(rings[0]![0]).toBe(rings[0]![rings[0]!.length - 1]);
    expect(new Set(rings[0])).toEqual(new Set([1, 2, 3, 4, 5]));
  });
  it('reports segments that never close', () => {
    expect(assembleRings([[1, 2], [2, 3]]).unclosed).toBe(1);
  });
});

it('computes the area of a ~1 km square', () => {
  const d = 1 / 111.32 / Math.cos((47 * Math.PI) / 180);
  const sq: LonLat[] = [[8, 47], [8 + d, 47], [8 + d, 47 + 1 / 110.54], [8, 47 + 1 / 110.54], [8, 47]];
  expect(ringAreaKm2(sq)).toBeCloseTo(1, 2);
});
