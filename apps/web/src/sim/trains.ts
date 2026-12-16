import {
  blendStep, effectiveStops, MOTION, pointAt, serviceDayStartUtc, tripProgress,
  type BlendState, type DayFile, type EffectiveStop, type Point, type Shape, type TrainKind,
} from '@ls/shared';
import type { Network } from '../data/load.ts';

/** How long (simulated seconds) a train's trail reaches back. Long-distance trains get the longest trail. */
export const TRAIL_SECONDS: Record<TrainKind, number> = { long: 110, regional: 60 };

export interface TripState {
  key: string;
  kind: TrainKind;
  line: string;
  num: string;
  headsign: string;
  shape: Shape & { tunnel: Uint8Array };
  stops: EffectiveStop[];
  dayStart: number;
  /** Visible window in seconds of the service day. */
  from: number;
  to: number;
  blend?: BlendState | undefined;
}

export interface VisibleTrain {
  trip: TripState;
  head: Point;
  headDist: number;
  tailDist: number;
  status: string;
  speed: number;
  /** 0…1: fades in before departure at the first stop and out after the last arrival. */
  alpha: number;
  inTunnel: boolean;
}

/** All trips of the loaded service days, and the logic to find where each one is right now. */
export class TrainSet {
  readonly trips: TripState[] = [];
  private lastEpoch = -1;
  private lastNow = 0;

  constructor(network: Network, days: DayFile[]) {
    for (const day of days) {
      const dayStart = serviceDayStartUtc(day.date);
      for (const t of day.trips) {
        const pattern = network.file.patterns[t.pattern]!;
        const arr = t.t.filter((_, i) => i % 2 === 0), dep = t.t.filter((_, i) => i % 2 === 1);
        const stops = effectiveStops({ stopDist: pattern.dist, arr, dep });
        const line = day.lines[t.line]!;
        this.trips.push({
          key: `${day.date}/${t.id}/${t.first}`, kind: line.kind, line: `${line.cat === line.name.replace(/\d+$/, '') ? '' : `${line.cat} `}${line.name}`,
          num: t.num, headsign: t.headsign, shape: network.shapes[pattern.shape]!, stops, dayStart,
          from: stops[0]!.dep - MOTION.preDeparture, to: stops[stops.length - 1]!.arr + MOTION.postArrival,
        });
      }
    }
  }

  /** Positions of all trains visible at `nowMs`. `epoch` changes when the clock jumps (no blending then). */
  update(nowMs: number, epoch: number): VisibleTrain[] {
    const dt = epoch === this.lastEpoch ? Math.max(0, (nowMs - this.lastNow) / 1000) : 0;
    const reset = epoch !== this.lastEpoch || dt > 30;
    this.lastEpoch = epoch;
    this.lastNow = nowMs;
    const out: VisibleTrain[] = [];
    for (const trip of this.trips) {
      const t = (nowMs - trip.dayStart) / 1000;
      if (t < trip.from || t > trip.to) { trip.blend = undefined; continue; }
      const p = tripProgress(trip.stops, t);
      if (p.status === 'inactive' || p.status === 'cancelled') { trip.blend = undefined; continue; }
      trip.blend = blendStep(reset ? undefined : trip.blend, p.dist, dt);
      const headDist = trip.blend.shown;
      // Trail: the same position function, evaluated a little earlier (never recorded).
      const back = tripProgress(trip.stops, t - TRAIL_SECONDS[trip.kind]);
      const tailDist = Math.min(headDist, back.status === 'inactive' ? trip.stops[0]!.dist : back.dist);
      const first = trip.stops[0]!, last = trip.stops[trip.stops.length - 1]!;
      const alpha = p.status === 'waiting' ? Math.min(1, (t - trip.from) / 60)
        : p.status === 'arrived' ? Math.max(0, 1 - (t - last.arr) / MOTION.postArrival) : 1;
      const head = pointAt(trip.shape, headDist);
      const i = Math.min(trip.shape.tunnel.length - 1, Math.max(0, findIndex(trip.shape, headDist)));
      out.push({
        trip, head, headDist, tailDist, status: p.status, speed: p.speed, alpha: first ? alpha : 0,
        inTunnel: trip.shape.tunnel[i] === 1,
      });
    }
    return out;
  }
}

function findIndex(shape: Shape, d: number): number {
  let lo = 0, hi = shape.dist.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (shape.dist[mid]! <= d) lo = mid; else hi = mid; }
  return lo;
}
