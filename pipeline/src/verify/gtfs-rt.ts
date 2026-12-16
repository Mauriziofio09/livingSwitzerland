/**
 * VERIFY: does the GTFS Realtime feed work with our key? Which header fields does it have (FeedVersion)?
 * Do its trip_ids match the static timetable?
 * Makes exactly ONE request (limit: 2 per minute per key). The key is never printed.
 * Usage: node --env-file=.env pipeline/src/verify/gtfs-rt.ts [gtfs zip]
 */
import { ProtoReader, text, type WireValue } from '@ls/shared';
import { loadConfig } from '@ls/shared';
import { readZipCsv } from '../lib/csv.ts';
import { politeFetch } from '../lib/http.ts';
import { writeFileSync } from 'node:fs';

const key = process.env.OPENTRANSPORTDATA_API_KEY?.trim();
if (!key) { console.error('OPENTRANSPORTDATA_API_KEY is empty in .env'); process.exit(1); }
const { userAgent } = loadConfig(process.env);

const t0 = Date.now();
const res = await politeFetch('https://api.opentransportdata.swiss/la/gtfs-rt', {
  userAgent,
  headers: { Authorization: `Bearer ${key}`, 'Accept-Encoding': 'br, gzip, deflate' },
  maxRetries: 1,
  baseDelayMs: 35_000,
});
const body = new Uint8Array(await res.arrayBuffer());
console.log(`HTTP ${res.status} in ${Date.now() - t0} ms | content-type ${res.headers.get('content-type')} | content-encoding ${res.headers.get('content-encoding')} | decoded size ${(body.length / 1e6).toFixed(2)} MB`);
if (!res.ok) { console.log(text(body.subarray(0, 300))); process.exit(1); }
// Keep one raw sample so later analysis does not need another request.
writeFileSync(new URL('../../../data/gtfs-rt-sample.pb', import.meta.url), body);

const show = (v: WireValue) => (v.wire === 0 ? v.value : v.wire === 2 ? JSON.stringify(text(v.bytes).slice(0, 80)) : `<${v.bytes.length} bytes>`);

// FeedMessage: 1 = header, 2 = entity (repeated)
const msg = new ProtoReader(body);
const tripIds: string[] = [];
let entities = 0, withTripUpdate = 0, cancelled = 0, stopUpdates = 0, vehicles = 0, alerts = 0;
const relationships = new Map<number, number>();
const delays: number[] = [];
while (!msg.done) {
  const { field, v } = msg.next();
  if (field === 1 && v.wire === 2) {
    console.log('FeedHeader fields (number → value):');
    const h = new ProtoReader(v.bytes);
    while (!h.done) { const f = h.next(); console.log(`  ${f.field} → ${show(f.v)}`); }
    console.log('  (standard: 1 gtfs_realtime_version, 2 incrementality, 3 timestamp, 4 feed_version)');
  } else if (field === 2 && v.wire === 2) {
    entities++;
    const e = new ProtoReader(v.bytes);
    while (!e.done) {
      const ef = e.next();
      if (ef.field === 4) vehicles++;
      if (ef.field === 5) alerts++;
      if (ef.field !== 3 || ef.v.wire !== 2) continue;
      withTripUpdate++;
      const tu = new ProtoReader(ef.v.bytes); // TripUpdate: 1 trip, 2 stop_time_update
      while (!tu.done) {
        const tf = tu.next();
        if (tf.field === 1 && tf.v.wire === 2) {
          const td = new ProtoReader(tf.v.bytes); // TripDescriptor: 1 trip_id, 4 schedule_relationship
          while (!td.done) {
            const d = td.next();
            if (d.field === 1 && d.v.wire === 2) tripIds.push(text(d.v.bytes));
            if (d.field === 4 && d.v.wire === 0) {
              relationships.set(d.v.value, (relationships.get(d.v.value) ?? 0) + 1);
              if (d.v.value === 3) cancelled++;
            }
          }
        } else if (tf.field === 2 && tf.v.wire === 2) {
          stopUpdates++;
          const stu = new ProtoReader(tf.v.bytes); // StopTimeUpdate: 2 arrival, 3 departure → StopTimeEvent: 1 delay
          while (!stu.done) {
            const s = stu.next();
            if ((s.field === 2 || s.field === 3) && s.v.wire === 2) {
              const ev = new ProtoReader(s.v.bytes);
              while (!ev.done) { const x = ev.next(); if (x.field === 1 && x.v.wire === 0) delays.push(x.v.value > 2 ** 31 ? x.v.value - 2 ** 64 : x.v.value); }
            }
          }
        }
      }
    }
  }
}
console.log(`entities ${entities} | trip updates ${withTripUpdate} | stop time updates ${stopUpdates} | vehicle positions ${vehicles} | alerts ${alerts}`);
console.log(`trip schedule_relationship counts (0 scheduled, 1 added, 2 unscheduled, 3 canceled, 5 replacement, 7 deleted): ${JSON.stringify(Object.fromEntries(relationships))}`);
const late = delays.filter((d) => d >= 180).length;
console.log(`stop delays: ${delays.length} values | ≥3 min: ${late} | max ${delays.reduce((m, d) => Math.max(m, d), -Infinity)} s | cancelled trips ${cancelled}`);
console.log(`example trip_ids: ${tripIds.slice(0, 3).join(' | ')}`);

const zip = process.argv[2] ?? 'data/raw/gtfs_fp2027.zip';
const railRoutes = new Set<string>();
for await (const r of readZipCsv(zip, 'routes.txt')) { const t = +(r.route_type ?? 0); if (t >= 100 && t <= 117) railRoutes.add(r.route_id ?? ''); }
const staticIds = new Set<string>();
const railTrips = new Set<string>();
for await (const t of readZipCsv(zip, 'trips.txt')) {
  staticIds.add(t.trip_id ?? '');
  if (railRoutes.has(t.route_id ?? '')) railTrips.add(t.trip_id ?? '');
}
const matched = tripIds.filter((id) => staticIds.has(id)).length;
console.log(`trip updates for rail trips: ${tripIds.filter((id) => railTrips.has(id)).length}`);
const buckets = [-Infinity, -60, 60, 180, 600, 1800, Infinity];
const names = ['< -1 min', '±1 min', '1–3 min', '3–10 min', '10–30 min', '≥ 30 min'];
console.log(`delay distribution (all stop events): ${names.map((n, i) => `${n}: ${delays.filter((d) => d >= buckets[i]! && d < buckets[i + 1]!).length}`).join(' | ')}`);
console.log(`trip_ids found in static ${zip}: ${matched}/${tripIds.length} (${((100 * matched) / Math.max(1, tripIds.length)).toFixed(1)}%)`);
console.log(`unmatched examples: ${tripIds.filter((id) => !staticIds.has(id)).slice(0, 5).join(' | ')}`);
