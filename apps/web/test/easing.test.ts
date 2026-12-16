import { describe, expect, it } from 'vitest';
import { ease, lerp, lerpAngle } from '../src/scene/easing.ts';

describe('camera easing', () => {
  it('starts at 0, ends at 1, is symmetric and monotonic', () => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(0.5)).toBeCloseTo(0.5);
    for (let t = 0; t < 1; t += 0.01) expect(ease(t + 0.01)).toBeGreaterThanOrEqual(ease(t));
  });
  it('interpolates numbers', () => expect(lerp(10, 20, 0.25)).toBe(12.5));
  it('turns the short way round', () => {
    expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(360);
    expect(lerpAngle(10, 350, 0.5)).toBeCloseTo(0);
    expect(lerpAngle(352, 346, 1)).toBeCloseTo(346);
  });
});
