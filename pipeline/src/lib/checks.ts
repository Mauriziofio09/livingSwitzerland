/** Plausibility checks for a computed path between two stops. Each returns a list of problems (empty = fine). */
export interface PathFacts {
  /** Straight-line distance between the two stops, m. */
  straight: number;
  /** Length of the computed path, m. */
  length: number;
  /** Shortest scheduled run time of any trip on this pair, s. */
  minRunTime: number;
  /** Gauges (mm) of every edge on the path; [] = unknown. */
  edgeGauges: readonly (readonly number[])[];
}

export const LIMITS = { maxDetourRatio: 1.6, minDetourMetres: 1000, maxSpeedKmh: 250 } as const;

export function checkPath(f: PathFacts): string[] {
  const problems: string[] = [];
  const ratio = f.straight > 0 ? f.length / f.straight : 1;
  if (ratio > LIMITS.maxDetourRatio && f.length - f.straight > LIMITS.minDetourMetres) {
    problems.push(`detour: path ${(f.length / 1000).toFixed(1)} km is ${ratio.toFixed(2)}× the straight line`);
  }
  const kmh = f.minRunTime > 0 ? (f.length / f.minRunTime) * 3.6 : Infinity;
  if (kmh > LIMITS.maxSpeedKmh) problems.push(`too fast: ${kmh.toFixed(0)} km/h needed`);
  // Gauge jump: no single gauge fits every edge with a known gauge.
  let common: number[] | undefined;
  for (const g of f.edgeGauges) {
    if (g.length === 0) continue;
    common = common ? common.filter((x) => g.includes(x)) : [...g];
  }
  if (common && common.length === 0) problems.push('gauge jump: path mixes standard and narrow gauge');
  return problems;
}
