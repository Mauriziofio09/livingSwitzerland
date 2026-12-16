/**
 * VERIFY: which route_type values exist in routes.txt?
 * Prints every type with number of routes, number of trips, an example and the top agencies.
 * Usage: node pipeline/src/verify/gtfs-route-types.ts data/raw/gtfs_fp2027.zip
 */
import { readZipCsv } from '../lib/csv.ts';

const zip = process.argv[2] ?? 'data/raw/gtfs_fp2027.zip';

const agencyName = new Map<string, string>();
for await (const a of readZipCsv(zip, 'agency.txt')) agencyName.set(a.agency_id ?? '', a.agency_name ?? '');

interface TypeStats { routes: number; trips: number; example: string; agencies: Map<string, number>; descs: Map<string, number> }
const stats = new Map<string, TypeStats>();
const routeType = new Map<string, string>();
const routeAgency = new Map<string, string>();

for await (const r of readZipCsv(zip, 'routes.txt')) {
  const t = r.route_type ?? '?';
  routeType.set(r.route_id ?? '', t);
  routeAgency.set(r.route_id ?? '', r.agency_id ?? '');
  let s = stats.get(t);
  if (!s) {
    s = { routes: 0, trips: 0, example: `${r.route_short_name} (${r.route_desc}) – ${agencyName.get(r.agency_id ?? '')}`, agencies: new Map(), descs: new Map() };
    stats.set(t, s);
  }
  s.routes++;
  s.descs.set(r.route_desc ?? '', (s.descs.get(r.route_desc ?? '') ?? 0) + 1);
}

for await (const t of readZipCsv(zip, 'trips.txt')) {
  const type = routeType.get(t.route_id ?? '') ?? '?';
  const s = stats.get(type);
  if (!s) continue;
  s.trips++;
  const ag = agencyName.get(routeAgency.get(t.route_id ?? '') ?? '') ?? '?';
  s.agencies.set(ag, (s.agencies.get(ag) ?? 0) + 1);
}

const top = (m: Map<string, number>, n: number) =>
  [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k || '∅'}:${v}`).join(', ');

console.log('route_type | routes | trips (all calendar) | example | route_desc values | top agencies');
for (const [type, s] of [...stats].sort((a, b) => Number(a[0]) - Number(b[0]))) {
  console.log(`${type} | ${s.routes} | ${s.trips} | ${s.example} | ${top(s.descs, 8)} | ${top(s.agencies, 5)}`);
}
