/**
 * Milestone 2 proof: drive every trip of a day file second by second, exactly like the browser does
 * (tripProgress → blendStep → pointAt), and check that
 *   - a train never moves backwards along its shape,
 *   - it never jumps (no step faster than MAX_SPEED, in 3D, including height),
 *   - it stands exactly at the platform from arrival to departure,
 *   - the track never gets steeper than MAX_GRADE (heights are plausible).
 * Usage: node pipeline/src/verify/corridor-motion.ts [date]
 */
import { readFileSync } from 'node:fs';
import {
  blendStep, decodeShape, effectiveStops, MOTION, pointAt, tripProgress,
  type BlendState, type DayFile, type NetworkFile,
} from '@ls/shared';

const DIR = 'data/build/m2';
const MAX_SPEED = 200 / 3.6; // m/s; nothing on this line is faster than 200 km/h
const MAX_GRADE = 0.06; // 60 ‰ over 100 m; Swiss standard-gauge main lines stay below ~30 ‰
const date = process.argv[2] ?? '20261216';

const net = JSON.parse(readFileSync(`${DIR}/network.json`, 'utf8')) as NetworkFile;
const day = JSON.parse(readFileSync(`${DIR}/day-${date}.json`, 'utf8')) as DayFile;
const shapes = net.shapes.map(decodeShape);

// Heights: steepest grade over any 100 m window of each shape.
let maxGrade = 0, maxGradeAt = '';
shapes.forEach((s, k) => {
  let j = 0;
  for (let i = 0; i < s.dist.length; i++) {
    while (s.dist[i]! - s.dist[j]! > 100) j++;
    const run = s.dist[i]! - s.dist[j]!;
    if (run < 80) continue;
    const g = Math.abs(s.h[i]! - s.h[j]!) / run;
    if (g > maxGrade) { maxGrade = g; maxGradeAt = `shape ${k} at ${(s.dist[i]! / 1000).toFixed(2)} km`; }
  }
});

const problems: string[] = [];
let samples = 0, maxStep = 0, maxStepTrip = '', stopChecks = 0;
for (const trip of day.trips) {
  const pattern = net.patterns[trip.pattern]!;
  const shape = shapes[pattern.shape]!;
  const arr = trip.t.filter((_, i) => i % 2 === 0), dep = trip.t.filter((_, i) => i % 2 === 1);
  const stops = effectiveStops({ stopDist: pattern.dist, arr, dep });
  const label = `${day.lines[trip.line]!.name} ${trip.num} (${trip.id})`;
  // The effective timetable must equal the published one wherever it gives a real dwell.
  stops.forEach((s, i) => {
    if (arr[i]! !== dep[i]!) {
      stopChecks++;
      if (s.arr !== arr[i] || s.dep !== dep[i]) problems.push(`${label}: stop ${i} times changed`);
    }
  });
  let blend: BlendState | undefined;
  let prev: { d: number; x: number; y: number; z: number } | undefined;
  const from = stops[0]!.dep - MOTION.preDeparture, to = stops[stops.length - 1]!.arr + MOTION.postArrival;
  for (let t = from; t <= to; t += 1) {
    const p = tripProgress(stops, t);
    blend = blendStep(blend, p.dist, 1);
    const d = blend.shown;
    samples++;
    if (prev && d < prev.d - 1e-6) problems.push(`${label}: moved backwards at ${t} s`);
    const pt = pointAt(shape, d);
    // Local metric coordinates (good enough for 1 s steps).
    const x = pt.lon * 111_320 * Math.cos((pt.lat * Math.PI) / 180), y = pt.lat * 110_540, z = pt.h;
    if (prev) {
      const step = Math.hypot(x - prev.x, y - prev.y, z - prev.z);
      if (step > maxStep) { maxStep = step; maxStepTrip = `${label} at ${t} s`; }
      if (step > MAX_SPEED * 1.05) problems.push(`${label}: jump of ${step.toFixed(0)} m at ${t} s`);
    }
    // Standing at a stop: exactly at the platform.
    for (const s of stops) if (t >= s.arr && t <= s.dep && Math.abs(d - s.dist) > 0.5) {
      problems.push(`${label}: ${(d - s.dist).toFixed(1)} m off the platform at ${t} s`);
    }
    prev = { d, x, y, z };
  }
}

console.log(`${day.trips.length} trips, ${samples.toLocaleString('en')} one-second samples, ${stopChecks} timetabled dwells checked`);
console.log(`largest 1-second step: ${maxStep.toFixed(1)} m = ${(maxStep * 3.6).toFixed(0)} km/h (${maxStepTrip})`);
console.log(`steepest 100 m of track: ${(maxGrade * 1000).toFixed(0)} ‰ (${maxGradeAt})`);
if (maxGrade > MAX_GRADE) problems.push(`grade ${(maxGrade * 1000).toFixed(0)} ‰ is implausible`);
const unique = [...new Set(problems)];
console.log(unique.length ? `${unique.length} PROBLEMS:\n  ${unique.slice(0, 30).join('\n  ')}` : 'no problems: no backwards movement, no jumps, every train stands at its platform');
process.exitCode = unique.length ? 1 : 0;
