import { zurichDate, zurichToUtc, parseDate } from '@ls/shared';

/**
 * The simulation clock. Real time = local clock + server offset (set from API responses, Milestone 3).
 * For testing: ?t=HH:MM[:SS] starts at that Zurich time today, ?date=YYYYMMDD picks the day, ?speed=N runs N× faster.
 */
export class SimClock {
  /** Server time − local time, ms. */
  serverOffset = 0;
  speed = 1;
  private anchorReal = performance.now();
  private anchorSim: number;
  /** Increases whenever time jumps, so animations can reset instead of blending. */
  epoch = 0;

  constructor(params: URLSearchParams) {
    this.speed = Number(params.get('speed') ?? 1) || 1;
    const t = params.get('t');
    const now = Date.now() + this.serverOffset;
    if (t && /^\d{1,2}:\d{2}(:\d{2})?$/.test(t)) {
      const [y, m, d] = parseDate(params.get('date') ?? zurichDate(now));
      const [hh, mm, ss = 0] = t.split(':').map(Number) as [number, number, number?];
      this.anchorSim = zurichToUtc(y, m, d, hh, mm, ss);
    } else {
      this.anchorSim = now;
    }
  }

  /** Current simulated instant (UTC ms). */
  now(): number {
    return this.anchorSim + (performance.now() - this.anchorReal) * this.speed;
  }

  jumpTo(utcMs: number): void {
    this.anchorSim = utcMs;
    this.anchorReal = performance.now();
    this.epoch++;
  }
}
