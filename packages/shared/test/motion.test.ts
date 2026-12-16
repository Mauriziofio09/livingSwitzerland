import { describe, expect, it } from 'vitest';
import {
  blendStep, effectiveStops, MOTION, pointAt, rebase, segmentMotion, tripProgress, type Shape, type TripSchedule,
} from '../src/motion.ts';

// A simple trip: 3 stops on a 10 km straight line. 08:00 dep, 08:05 arr/dep (no dwell), 08:10 arr.
const H = 3600;
const trip: TripSchedule = { stopDist: [0, 4000, 10000], arr: [8 * H, 8 * H + 300, 8 * H + 600], dep: [8 * H, 8 * H + 300, 8 * H + 600] };

/** Sample a whole trip every `step` seconds and return the distances. */
function sample(tp: TripSchedule, step: number, delays?: Parameters<typeof effectiveStops>[1]) {
  const stops = effectiveStops(tp, delays);
  const out: { t: number; dist: number; speed: number; status: string }[] = [];
  for (let t = tp.dep[0]! - 200; t <= tp.arr[tp.arr.length - 1]! + 1000; t += step) {
    const p = tripProgress(stops, t);
    out.push({ t, dist: p.dist, speed: p.speed, status: p.status });
  }
  return out;
}

describe('segmentMotion (accelerate, cruise, brake)', () => {
  it('starts and ends at standstill and covers exactly L', () => {
    expect(segmentMotion(4000, 300, 0)).toEqual({ s: 0, v: 0 });
    const end = segmentMotion(4000, 300, 300);
    expect(end.s).toBeCloseTo(4000, 6);
    expect(end.v).toBeCloseTo(0, 6);
  });
  it('is monotonic and never exceeds the acceleration', () => {
    let prev = segmentMotion(4000, 300, 0);
    for (let t = 0.5; t <= 300; t += 0.5) {
      const cur = segmentMotion(4000, 300, t);
      expect(cur.s).toBeGreaterThanOrEqual(prev.s);
      expect(Math.abs(cur.v - prev.v) / 0.5).toBeLessThanOrEqual(MOTION.accel + 1e-9);
      prev = cur;
    }
  });
  it('accelerates harder when the run is tight, cruising at most 1.33x the average speed', () => {
    // 5080 m in 180 s (Sempach → Nottwil): impossible at 0.5 m/s², a triangle would peak at 203 km/h.
    const L = 5080, T = 180;
    let peak = 0;
    for (let t = 0; t <= T; t += 0.5) peak = Math.max(peak, segmentMotion(L, T, t).v);
    expect(peak).toBeCloseTo((L / T) * (4 / 3), 6);
    expect(segmentMotion(L, T, T / 2).s).toBeCloseTo(L / 2, 6); // symmetric
    expect(segmentMotion(L, T, T).s).toBeCloseTo(L, 6);
  });
  it('keeps the gentle 0.5 m/s² profile when there is enough time', () => {
    const t = (300 - Math.sqrt(300 * 300 - (4 * 4000) / 0.5)) / 2;
    expect(segmentMotion(4000, 300, t).v).toBeCloseTo(0.5 * t, 6);
  });
  it('handles zero-length or zero-time runs without NaN', () => {
    expect(segmentMotion(0, 60, 30)).toEqual({ s: 0, v: 0 });
    expect(segmentMotion(100, 0, 0).s).toBe(100);
  });
});

describe('stops', () => {
  it('stands still between arrival and departure', () => {
    const tp: TripSchedule = { ...trip, dep: [8 * H, 8 * H + 360, 8 * H + 600] }; // 60 s dwell at stop 1
    const stops = effectiveStops(tp);
    const p = tripProgress(stops, 8 * H + 330);
    expect(p.status).toBe('stopped');
    expect(p.dist).toBe(4000);
    expect(p.speed).toBe(0);
  });
  it('assumes a short stop when arrival = departure, without breaking the runs', () => {
    const stops = effectiveStops(trip);
    expect(stops[1]!.dep - stops[1]!.arr).toBe(MOTION.assumedDwell);
    expect(stops[1]!.arr).toBe(8 * H + 300 - MOTION.assumedDwell / 2);
    expect(tripProgress(stops, 8 * H + 300).status).toBe('stopped');
  });
  it('waits at the origin before departure and disappears after arrival', () => {
    const stops = effectiveStops(trip);
    expect(tripProgress(stops, 8 * H - 60).status).toBe('waiting');
    expect(tripProgress(stops, 8 * H - 1000).status).toBe('inactive');
    expect(tripProgress(stops, 8 * H + 630).status).toBe('arrived');
    expect(tripProgress(stops, 8 * H + 700).status).toBe('inactive');
  });
  it('never jumps and never goes backwards over a whole trip', () => {
    const s = sample(trip, 0.25);
    for (let i = 1; i < s.length; i++) {
      const dd = s[i]!.dist - s[i - 1]!.dist;
      expect(dd).toBeGreaterThanOrEqual(0);
      expect(dd).toBeLessThan(80 * 0.25); // never faster than 80 m/s in one step
    }
  });
});

describe('delays', () => {
  it('shifts times and carries the last known delay forward', () => {
    const stops = effectiveStops(trip, { stops: [undefined, { arr: 120, dep: 180 }, undefined] });
    expect(stops[0]!.dep).toBe(8 * H + 120); // before the first prediction: first known delay
    expect(stops[2]!.arr).toBe(8 * H + 600 + 180); // carried forward from stop 1's departure delay
  });
  it('keeps times monotonic when predictions contradict each other', () => {
    const stops = effectiveStops(trip, { stops: [{ dep: 400 }, { arr: 0 }, undefined] });
    expect(stops[1]!.arr).toBeGreaterThanOrEqual(stops[0]!.dep + MOTION.minRun);
    for (const s of stops) expect(s.dep).toBeGreaterThanOrEqual(s.arr);
  });
  it('runs through skipped stops without stopping', () => {
    const stops = effectiveStops(trip, { stops: [undefined, { skipped: true }, undefined] });
    expect(stops.map((s) => s.index)).toEqual([0, 2]);
    const p = tripProgress(stops, 8 * H + 300);
    expect(p.status).toBe('moving');
    expect(p.speed).toBeGreaterThan(0);
  });
  it('marks cancelled trips', () => {
    expect(tripProgress(effectiveStops(trip), 8 * H + 100, true).status).toBe('cancelled');
  });
  it('works with service-day times past 24:00', () => {
    const late: TripSchedule = { stopDist: [0, 5000], arr: [24.5 * H, 24.5 * H + 400], dep: [24.5 * H, 24.5 * H + 400] };
    const p = tripProgress(effectiveStops(late), 24.5 * H + 200);
    expect(p.status).toBe('moving');
    expect(p.dist).toBeCloseTo(2500, 0);
  });
});

describe('pointAt', () => {
  const shape: Shape = { dist: [0, 1000, 2000], lon: [8, 8.01, 8.01], lat: [47, 47, 47.009], h: [400, 420, 420] };
  it('interpolates position and height', () => {
    const p = pointAt(shape, 500);
    expect(p.lon).toBeCloseTo(8.005);
    expect(p.h).toBeCloseTo(410);
    expect(p.heading).toBeCloseTo(90, 0); // east
  });
  it('turns the heading in the curve and clamps at the ends', () => {
    expect(pointAt(shape, 1500).heading).toBeCloseTo(0, 0); // north
    expect(pointAt(shape, 5000).lat).toBeCloseTo(47.009);
  });
});

describe('blending', () => {
  it('starts exactly on target', () => expect(blendStep(undefined, 100, 0.016)).toEqual({ shown: 100, offset: 0 }));
  it('glides forward to a target that jumped ahead', () => {
    let st = rebase({ shown: 100, offset: 0 }, 300); // new data: train is 200 m further
    expect(st.shown).toBe(100);
    for (let i = 0; i < 60 * 10; i++) st = blendStep(st, 300, 1 / 60);
    expect(st.shown).toBeCloseTo(300, 0);
  });
  it('waits instead of going backwards when the target jumps behind', () => {
    let st = rebase({ shown: 500, offset: 0 }, 300);
    let target = 300;
    let prevShown = st.shown;
    for (let i = 0; i < 60 * 20; i++) {
      target += 20 / 60; // the train keeps moving at 20 m/s
      st = blendStep(st, target, 1 / 60);
      expect(st.shown).toBeGreaterThanOrEqual(prevShown);
      prevShown = st.shown;
    }
    expect(st.shown).toBeCloseTo(target, 0);
  });
});
