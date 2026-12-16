/**
 * VERIFY: rail trips per day, stop events, times after midnight, peak trains running at once.
 * Usage: node pipeline/src/verify/gtfs-day-stats.ts [zip] [dates...]
 */
import { readZipCsv } from '../lib/csv.ts';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { activeServices, parseGtfsTime } from '../lib/gtfs-time.ts';

const zip = process.argv[2] ?? 'data/raw/gtfs_fp2027.zip';
const dates = process.argv.slice(3).length ? process.argv.slice(3) : ['20261216', '20261219', '20261220'];

/** Decided after looking at every route_type: 100–117 are trains (incl. rack railways 116 and extra trains 117). */
const isRail = (t: number) => t >= 100 && t <= 117;

const railRoutes = new Map<string, number>();
for await (const r of readZipCsv(zip, 'routes.txt')) if (isRail(+(r.route_type ?? 0))) railRoutes.set(r.route_id ?? '', +(r.route_type ?? 0));

const tripService = new Map<string, string>();
const tripType = new Map<string, number>();
for await (const t of readZipCsv(zip, 'trips.txt')) {
  const type = railRoutes.get(t.route_id ?? '');
  if (type === undefined) continue;
  tripService.set(t.trip_id ?? '', t.service_id ?? '');
  tripType.set(t.trip_id ?? '', type);
}

const calendar = [];
for await (const c of readZipCsv(zip, 'calendar.txt')) calendar.push(c);
const calDates = [];
for await (const c of readZipCsv(zip, 'calendar_dates.txt')) calDates.push(c);
const services = activeServices(calendar, calDates, dates);

let freqRail = 0;
for await (const f of readZipCsv(zip, 'frequencies.txt')) if (tripService.has(f.trip_id ?? '')) freqRail++;

// Stream stop_times once. Fast path: trip_id is the first quoted field, so we skip non-rail lines without full parsing.
const first = new Map<string, number>();
const last = new Map<string, number>();
const stopCount = new Map<string, number>();
/** Trips with at least one Swiss stop (Swiss stops use SLOID ids, foreign stops use UIC numbers). */
const swiss = new Set<string>();
let lines = 0, railStopEvents = 0, equalArrDep = 0, maxTime = 0;
const proc = spawn('unzip', ['-p', zip, 'stop_times.txt']);
for await (const line of createInterface({ input: proc.stdout, crlfDelay: Infinity })) {
  lines++;
  const end = line.indexOf('","');
  const tripId = line.slice(1, end);
  if (!tripService.has(tripId)) continue;
  const f = line.split('","');
  const arr = parseGtfsTime(f[1] ?? ''), dep = parseGtfsTime(f[2] ?? '');
  railStopEvents++;
  if ((f[3] ?? '').startsWith('ch:1:sloid')) swiss.add(tripId);
  if (arr === dep) equalArrDep++;
  maxTime = Math.max(maxTime, arr, dep);
  stopCount.set(tripId, (stopCount.get(tripId) ?? 0) + 1);
  if (!first.has(tripId) || dep < first.get(tripId)!) first.set(tripId, dep);
  if (!last.has(tripId) || arr > last.get(tripId)!) last.set(tripId, arr);
}

const fmt = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
console.log(`stop_times lines: ${lines.toLocaleString()} | rail stop events: ${railStopEvents.toLocaleString()} | rail trips (all days): ${tripService.size.toLocaleString()}`);
console.log(`rail stops with arrival == departure: ${(100 * equalArrDep / railStopEvents).toFixed(1)}% | latest time: ${fmt(maxTime)} | rail trips in frequencies.txt: ${freqRail}`);

for (const scope of ['all', 'swiss'] as const)
for (const date of dates) {
  const active = services.get(date)!;
  const trips = [...tripService].filter(([id, s]) => active.has(s) && (scope === 'all' || swiss.has(id))).map(([id]) => id);
  const after24 = trips.filter((id) => (last.get(id) ?? 0) >= 86400).length;
  // Trains running at once, per minute (trips of this service day only; yesterday's late trips not added here).
  const running = new Int32Array(30 * 60 + 1);
  for (const id of trips) {
    const a = Math.floor((first.get(id) ?? 0) / 60), b = Math.floor((last.get(id) ?? 0) / 60);
    running[Math.min(a, running.length - 1)]!++;
    running[Math.min(b, running.length - 1)]!--;
  }
  let cur = 0, peak = 0, peakAt = 0;
  const byHour: number[] = [];
  for (let m = 0; m < running.length; m++) {
    cur += running[m]!;
    if (cur > peak) { peak = cur; peakAt = m; }
    if (m % 60 === 30) byHour.push(cur);
  }
  const byType = new Map<number, number>();
  for (const id of trips) byType.set(tripType.get(id)!, (byType.get(tripType.get(id)!) ?? 0) + 1);
  const stopsToday = trips.reduce((n, id) => n + (stopCount.get(id) ?? 0), 0);
  console.log(`\n[${scope}] ${date}: ${trips.length.toLocaleString()} rail trips, ${stopsToday.toLocaleString()} stop events, ${after24} end after 24:00`);
  console.log(`  by type: ${[...byType].sort((a, b) => a[0] - b[0]).map(([t, n]) => `${t}:${n}`).join(' ')}`);
  console.log(`  peak at once: ${peak} at ${fmt(peakAt * 60)} | running at hh:30 from 00: ${byHour.slice(0, 26).join(' ')}`);
}
