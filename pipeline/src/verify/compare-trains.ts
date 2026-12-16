/**
 * Milestone 2 proof, part 2: compare three trains with an independent timetable source,
 * transport.opendata.ch (search.ch data, not our GTFS file). One stationboard request per train.
 * For every corridor stop we print: their times, our timetable, and where OUR SIMULATION puts the train
 * at their departure time (it must stand exactly at that station's platform).
 * Usage: node --env-file=.env pipeline/src/verify/compare-trains.ts
 */
import { readFileSync } from 'node:fs';
import {
  DEFAULT_USER_AGENT, effectiveStops, formatGtfsTime, serviceDayStartUtc, tripProgress,
  type DayFile, type NetworkFile,
} from '@ls/shared';
import { politeFetch } from '../lib/http.ts';

const DATE = '20261216';
const TRAINS = [
  { num: '2460', board: 'Luzern', at: '07:30' },   // IR27 Luzern → Olten (long distance)
  { num: '4710', board: 'Luzern', at: '07:00' },   // RE24 Luzern → Olten
  { num: '21120', board: 'Sursee', at: '07:10' },  // S1 Sursee → Luzern (southbound)
];

const net = JSON.parse(readFileSync('data/build/m2/network.json', 'utf8')) as NetworkFile;
const day = JSON.parse(readFileSync(`data/build/m2/day-${DATE}.json`, 'utf8')) as DayFile;
const dayStart = serviceDayStartUtc(DATE);
const iso = `${DATE.slice(0, 4)}-${DATE.slice(4, 6)}-${DATE.slice(6)}`;
const ua = process.env.USER_AGENT || DEFAULT_USER_AGENT;
const hhmm = (s: number) => formatGtfsTime(s).slice(0, 5);
/** "2026-12-16T07:18:00+0100" → seconds into the service day */
const toSec = (t: string | null) => (t ? (Date.parse(t.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')) - dayStart) / 1000 : undefined);

interface PassStop { station: { name: string }; arrival: string | null; departure: string | null }
// Note: `number` is the line ("27"); the train number is `name`, zero-padded ("002460").
interface Board { stationboard: { name: string; number: string; category: string; to: string; passList: PassStop[] }[] }

let mismatches = 0;
for (const train of TRAINS) {
  const trip = day.trips.find((t) => t.num === train.num);
  if (!trip) throw new Error(`train ${train.num} not in day file`);
  const pattern = net.patterns[trip.pattern]!;
  const arr = trip.t.filter((_, i) => i % 2 === 0), dep = trip.t.filter((_, i) => i % 2 === 1);
  const stops = effectiveStops({ stopDist: pattern.dist, arr, dep });

  const url = new URL('https://transport.opendata.ch/v1/stationboard');
  url.searchParams.set('station', train.board);
  url.searchParams.set('datetime', `${iso} ${train.at}`);
  url.searchParams.set('limit', '40');
  const board = (await (await politeFetch(url.toString(), { userAgent: ua })).json()) as Board;
  const theirs = board.stationboard.find((e) => Number(e.name) === Number(train.num));
  const line = day.lines[trip.line]!;
  console.log(`\n${line.cat} ${line.name} ${train.num} → ${trip.headsign}` + (theirs ? `   (transport.opendata.ch: ${theirs.category}${theirs.number} ${Number(theirs.name)} → ${theirs.to})` : '   NOT FOUND in transport.opendata.ch'));
  if (!theirs) { mismatches++; continue; }
  console.log('  station                 theirs arr/dep   ours arr/dep    simulation at their dep');
  pattern.stops.forEach((si, k) => {
    const st = net.stations[si]!;
    const p = theirs.passList.find((x) => x.station.name === st.name);
    const ta = toSec(p?.arrival ?? null), td = toSec(p?.departure ?? null);
    const ok = p && (ta === undefined || k === 0 || ta === arr[k]) && (td === undefined || k === pattern.stops.length - 1 || td === dep[k]);
    // Where does our simulation put the train at their departure (or arrival) time?
    const t = td ?? ta;
    let sim = '–';
    if (t !== undefined) {
      const pr = tripProgress(stops, t);
      const off = pr.dist - pattern.dist[k]!;
      sim = `${pr.status.padEnd(7)} ${Math.abs(off) < 0.5 ? 'at platform' : `${off.toFixed(0)} m away`}`;
    }
    if (!p) { console.log(`  · ${st.name.padEnd(22)} (not in their list)`); mismatches++; return; }
    if (!ok) mismatches++;
    const fmt = (a?: number, b?: number) => `${a === undefined ? '  –  ' : hhmm(a)} / ${b === undefined ? '  –  ' : hhmm(b)}`;
    console.log(`  ${ok ? '✓' : '✗'} ${st.name.padEnd(22)} ${fmt(ta, td)}   ${fmt(arr[k], dep[k])}   ${sim}`);
  });
}
console.log(`\n${mismatches === 0 ? 'all three trains match the independent source' : `${mismatches} mismatches`}`);
