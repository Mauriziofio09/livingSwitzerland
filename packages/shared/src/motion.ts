/**
 * How trains move. Pure functions, no rendering. All times are seconds after the start of the
 * service day (see time.ts); all distances are metres along the trip's shape.
 *
 * Overview:
 *   1. effectiveStops(): turn the timetable (+ delays) into a clean list of stops with arrival and
 *      departure times that always move forward, with a short assumed stop where arrival = departure.
 *   2. tripProgress(): where along the shape is the train at time t, how fast, and is it standing?
 *      Between two stops it accelerates, cruises and brakes (segmentMotion).
 *   3. pointAt(): turn a distance along the shape into lon/lat/height/heading.
 *   4. blendStep()/rebase(): when new delay data moves the target, glide there over a few seconds
 *      instead of jumping, and never go backwards.
 */

export const MOTION = {
  /** Comfortable acceleration and braking of a passenger train, m/s². */
  accel: 0.5,
  /** Assumed dwell time when the timetable gives arrival = departure (minute-rounded times), s. */
  assumedDwell: 30,
  /** A run between two stops is never squeezed below this many seconds. */
  minRun: 20,
  /** Show the train standing at its first stop this long before departure, s. */
  preDeparture: 180,
  /** …and at its last stop this long after arrival. */
  postArrival: 60,
} as const;

export type Status = 'inactive' | 'waiting' | 'stopped' | 'moving' | 'arrived' | 'cancelled';

/** Delay information for one stop, in seconds (positive = late). */
export interface StopDelay { arr?: number; dep?: number; skipped?: boolean }
export interface TripDelays { cancelled?: boolean; stops?: readonly (StopDelay | undefined)[] }

/** Timetable of one trip: per stop, distance along the shape and scheduled times. */
export interface TripSchedule { stopDist: readonly number[]; arr: readonly number[]; dep: readonly number[] }

export interface EffectiveStop { index: number; dist: number; arr: number; dep: number }

/**
 * Timetable + delays → stops with times the train can actually follow.
 * - Delays: a stop without a prediction uses the last known delay before it ("carry forward").
 *   Stops before the first prediction use the first prediction, so there is no sudden step.
 * - Skipped stops are removed: the train runs through them.
 * - Times are made monotonic: a train cannot leave before it arrives or arrive before it left.
 * - Where arrival = departure, a short stop is assumed by borrowing a few seconds from both runs.
 */
export function effectiveStops(trip: TripSchedule, delays?: TripDelays): EffectiveStop[] {
  const n = trip.stopDist.length;
  const d = delays?.stops ?? [];
  const firstKnown = d.findIndex((x) => x && (x.arr !== undefined || x.dep !== undefined));
  let carried = firstKnown >= 0 ? (d[firstKnown]!.arr ?? d[firstKnown]!.dep ?? 0) : 0;

  const stops: EffectiveStop[] = [];
  for (let i = 0; i < n; i++) {
    const di = d[i];
    const arrDelay = di?.arr ?? di?.dep ?? carried;
    const depDelay = di?.dep ?? arrDelay;
    carried = depDelay;
    const isEnd = i === 0 || i === n - 1;
    if (di?.skipped && !isEnd) continue;
    stops.push({ index: i, dist: trip.stopDist[i]!, arr: trip.arr[i]! + arrDelay, dep: trip.dep[i]! + depDelay });
  }

  // Monotonic times: dep ≥ arr, next arr ≥ this dep + a minimal run.
  for (let k = 0; k < stops.length; k++) {
    const s = stops[k]!;
    if (k > 0) s.arr = Math.max(s.arr, stops[k - 1]!.dep + MOTION.minRun);
    s.dep = Math.max(s.dep, s.arr);
  }

  // Assumed short stops. Each side may give at most half of its spare time (run − minRun), so two
  // neighbouring stops can never take more than the whole spare time of the run between them.
  const original = stops.map((s) => ({ arr: s.arr, dep: s.dep }));
  for (let k = 1; k < stops.length - 1; k++) {
    if (original[k]!.dep - original[k]!.arr >= 1) continue;
    const before = (original[k]!.arr - original[k - 1]!.dep - MOTION.minRun) / 2;
    const after = (original[k + 1]!.arr - original[k]!.dep - MOTION.minRun) / 2;
    const half = Math.max(0, Math.min(MOTION.assumedDwell / 2, before, after));
    stops[k]!.arr -= half;
    stops[k]!.dep += half;
  }
  return stops;
}

/**
 * Distance s and speed v after `tau` seconds on a run of length L metres taking T seconds,
 * starting and ending at standstill.
 *
 * Speed profile is a trapezoid: accelerate for `tr` seconds, cruise at vmax, brake for `tr` seconds.
 * The area under the speed curve must equal L:  vmax · (T − tr) = L, and vmax = accel · tr.
 * Solving  accel·tr² − accel·T·tr + L = 0  gives  tr = (T − √(T² − 4L/accel)) / 2.
 *
 * Timetables round to whole minutes, so a run is often scheduled tighter than the train could do it at
 * 0.5 m/s². A triangle (accelerate the whole first half) would then peak at 2× the average speed, which
 * looks absurd (an S-Bahn at 200 km/h). So accelerating and braking never take more than a quarter of
 * the run each (tr ≤ T/4): the train accelerates harder instead and cruises at most 1.33× the average.
 */
export function segmentMotion(L: number, T: number, tau: number, accel = MOTION.accel): { s: number; v: number } {
  if (T <= 0 || L <= 0) return { s: tau >= T ? Math.max(L, 0) : 0, v: 0 };
  const t = Math.min(Math.max(tau, 0), T);
  const disc = T * T - (4 * L) / accel;
  const tr = Math.min(disc > 0 ? (T - Math.sqrt(disc)) / 2 : T / 2, T / 4);
  const vmax = L / (T - tr);
  if (t < tr) return { s: (0.5 * vmax * t * t) / tr, v: (vmax * t) / tr };
  if (t <= T - tr) return { s: 0.5 * vmax * tr + vmax * (t - tr), v: vmax };
  const r = T - t;
  return { s: L - (0.5 * vmax * r * r) / tr, v: (vmax * r) / tr };
}

export interface Progress {
  status: Status;
  /** Metres along the shape. */
  dist: number;
  /** m/s */
  speed: number;
  /** Index (into the trip's stops) of the stop the train is at or has last left; -1 before departure. */
  lastStop: number;
  /** 0 at the first stop, 1 at the last, by distance. */
  progress: number;
}

/** Where is the train at time t (seconds of its service day)? */
export function tripProgress(stops: readonly EffectiveStop[], t: number, cancelled = false): Progress {
  const first = stops[0], last = stops[stops.length - 1];
  if (!first || !last) return { status: 'inactive', dist: 0, speed: 0, lastStop: -1, progress: 0 };
  const total = last.dist - first.dist;
  const frac = (dist: number) => (total > 0 ? (dist - first.dist) / total : 0);
  const result = (status: Status, dist: number, speed: number, lastStop: number): Progress =>
    ({ status, dist, speed, lastStop, progress: frac(dist) });

  if (cancelled) return result('cancelled', first.dist, 0, -1);
  if (t < first.dep - MOTION.preDeparture) return result('inactive', first.dist, 0, -1);
  if (t > last.arr + MOTION.postArrival) return result('inactive', last.dist, 0, last.index);
  if (t < first.dep) return result('waiting', first.dist, 0, -1);
  if (t >= last.arr) return result('arrived', last.dist, 0, last.index);

  // Binary search for the last stop whose arrival is ≤ t.
  let lo = 0, hi = stops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (stops[mid]!.arr <= t) lo = mid; else hi = mid - 1;
  }
  const s = stops[lo]!;
  if (t <= s.dep) return result('stopped', s.dist, 0, s.index);
  const next = stops[lo + 1]!;
  const m = segmentMotion(next.dist - s.dist, next.arr - s.dep, t - s.dep);
  return result('moving', s.dist + m.s, m.v, s.index);
}

/** A shape: a polyline with cumulative distance and a height per point. */
export interface Shape {
  /** Cumulative distance in metres, starting at 0, non-decreasing. */
  dist: ArrayLike<number>;
  lon: ArrayLike<number>;
  lat: ArrayLike<number>;
  /** Height in metres above the ellipsoid, already smoothed and tunnel-corrected. */
  h: ArrayLike<number>;
}

/** Index i with dist[i] ≤ d < dist[i+1] (clamped to the shape). */
export function shapeIndex(shape: Shape, d: number): number {
  const n = shape.dist.length;
  if (d <= shape.dist[0]!) return 0;
  if (d >= shape.dist[n - 1]!) return n - 2;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (shape.dist[mid]! <= d) lo = mid; else hi = mid;
  }
  return lo;
}

export interface Point { lon: number; lat: number; h: number; heading: number }

/**
 * Position at distance d along the shape, by linear interpolation between the two neighbouring points.
 * Heading (degrees clockwise from north) is measured over ±15 m, which smooths tiny kinks in the track.
 */
export function pointAt(shape: Shape, d: number): Point {
  const i = shapeIndex(shape, d);
  const d0 = shape.dist[i]!, d1 = shape.dist[i + 1]!;
  const f = d1 > d0 ? Math.min(1, Math.max(0, (d - d0) / (d1 - d0))) : 0;
  const lerp = (a: ArrayLike<number>) => a[i]! + (a[i + 1]! - a[i]!) * f;
  return { lon: lerp(shape.lon), lat: lerp(shape.lat), h: lerp(shape.h), heading: headingAt(shape, d) };
}

function lonLatAt(shape: Shape, d: number): [number, number] {
  const i = shapeIndex(shape, d);
  const d0 = shape.dist[i]!, d1 = shape.dist[i + 1]!;
  const f = d1 > d0 ? Math.min(1, Math.max(0, (d - d0) / (d1 - d0))) : 0;
  return [shape.lon[i]! + (shape.lon[i + 1]! - shape.lon[i]!) * f, shape.lat[i]! + (shape.lat[i + 1]! - shape.lat[i]!) * f];
}

export function headingAt(shape: Shape, d: number): number {
  const [lon0, lat0] = lonLatAt(shape, d - 15);
  const [lon1, lat1] = lonLatAt(shape, d + 15);
  const x = (lon1 - lon0) * Math.cos((lat0 * Math.PI) / 180);
  const y = lat1 - lat0;
  return ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
}

/**
 * Smooth corrections. The train is drawn at `shown`; `offset` is the remaining gap to the timetable
 * position (`target`), which shrinks exponentially (half-life ≈ 0.7·tau). The shown position never goes
 * backwards: if the new target is behind, the train simply waits until the timetable catches up.
 */
export interface BlendState { shown: number; offset: number }

export function blendStep(prev: BlendState | undefined, target: number, dt: number, tau = 1.5): BlendState {
  if (!prev) return { shown: target, offset: 0 };
  let offset = prev.offset * Math.exp(-Math.max(0, dt) / tau);
  if (Math.abs(offset) < 0.05) offset = 0;
  const shown = Math.max(prev.shown, target + offset);
  return { shown, offset: shown - target };
}

/** New data arrived and moved the target: keep showing the train where it is, the gap then decays. */
export function rebase(prev: BlendState | undefined, newTarget: number): BlendState {
  return prev ? { shown: prev.shown, offset: prev.shown - newTarget } : { shown: newTarget, offset: 0 };
}
