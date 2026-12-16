/**
 * Milestone 2: build network + day files for one corridor (Luzern – Olten).
 *
 *   GTFS  → rail trips that use the corridor, clipped to the corridor's stations
 *   OSM   → rail graph; each stop pair is routed once (turn-restricted, gauge-aware) and checked
 *   swisstopo terrain → a height for every shape point (tunnels/bridges interpolated, then smoothed)
 *
 * Output (data/build/m2): network.json, day-YYYYMMDD.json, path-checks.json
 * Usage: node --env-file=.env pipeline/src/build/corridor.ts [fromDate] [days]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addDays, encodeCoords, encodeHeights, haversine, loadConfig, trainKind, zurichDate,
  type DayFile, type NetworkFile,
} from '@ls/shared';
import { checkPath } from '../lib/checks.ts';
import { readZipCsv } from '../lib/csv.ts';
import { activeServices, parseGtfsTime } from '../lib/gtfs-time.ts';
import { readNodeCoords, readWays } from '../lib/osmpbf.ts';
import { bridgeAndTunnelHeights, densify, smoothHeights, type ProfilePoint } from '../lib/profile.ts';
import { buildRailGraph, EDGE_BRIDGE, EDGE_TUNNEL, nodesNear, type RailGraph } from '../lib/railgraph.ts';
import { route, type Candidate, type RouteResult } from '../lib/routing.ts';
import { TerrainSampler } from '../lib/terrain.ts';

const CORRIDOR = {
  name: 'luzern-olten',
  // GTFS parent stations along the line, found from the trains that use it (see docs/data.md).
  stations: [5000, 2021, 2028, 2012, 2020, 2009, 2008, 2011, 2007, 2010, 2006, 2005, 2004, 2003, 2002, 2001, 2000, 218]
    .map((n) => `Parentch:1:sloid:${n}`),
};
const ZIP = 'data/raw/gtfs_fp2027.zip';
const PBF = 'data/raw/switzerland-latest.osm.pbf';
const OUT = 'data/build/m2';
const TERRAIN_ZOOM = 15;
const GAUGES = [1435, 1000];

const cfg = loadConfig(process.env);
const fromDate = process.argv[2] ?? addDays(zurichDate(Date.now()), -1);
const dayCount = Number(process.argv[3] ?? 9);
const dates = Array.from({ length: dayCount }, (_, i) => addDays(fromDate, i));
const t0 = Date.now();
const log = (m: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(3)} s] ${m}`);

// ---------- GTFS ----------
interface Stop { id: string; parent: string; name: string; lon: number; lat: number; platform: string }
const stops = new Map<string, Stop>();
for await (const s of readZipCsv(ZIP, 'stops.txt')) {
  stops.set(s.stop_id!, { id: s.stop_id!, parent: s.parent_station || s.stop_id!, name: s.stop_name!, lon: +s.stop_lon!, lat: +s.stop_lat!, platform: s.platform_code ?? '' });
}
const inCorridor = new Set(CORRIDOR.stations);
for (const id of CORRIDOR.stations) if (!stops.has(id)) throw new Error(`Station ${id} not in stops.txt`);

const routes = new Map<string, { name: string; cat: string; type: number }>();
for await (const r of readZipCsv(ZIP, 'routes.txt')) {
  const type = +r.route_type!;
  if (type >= 100 && type <= 117) routes.set(r.route_id!, { name: r.route_short_name!, cat: r.route_desc!, type });
}
interface TripInfo { route: string; service: string; headsign: string; num: string }
const trips = new Map<string, TripInfo>();
for await (const t of readZipCsv(ZIP, 'trips.txt')) {
  if (routes.has(t.route_id!)) trips.set(t.trip_id!, { route: t.route_id!, service: t.service_id!, headsign: t.trip_headsign!, num: t.trip_short_name! });
}

interface Row { seq: number; stop: string; arr: number; dep: number }
const rowsByTrip = new Map<string, Row[]>();
for await (const st of readZipCsv(ZIP, 'stop_times.txt')) {
  if (!trips.has(st.trip_id!)) continue;
  const stop = stops.get(st.stop_id!);
  if (!stop || !inCorridor.has(stop.parent)) continue;
  const list = rowsByTrip.get(st.trip_id!) ?? rowsByTrip.set(st.trip_id!, []).get(st.trip_id!)!;
  list.push({ seq: +st.stop_sequence!, stop: st.stop_id!, arr: parseGtfsTime(st.arrival_time!), dep: parseGtfsTime(st.departure_time!) });
}
// Runs: consecutive stops (stop_sequence +1) inside the corridor, at least two of them.
interface Run { trip: string; rows: Row[] }
const runs: Run[] = [];
for (const [trip, rows] of rowsByTrip) {
  rows.sort((a, b) => a.seq - b.seq);
  let cur: Row[] = [];
  for (const r of rows) {
    if (cur.length && r.seq !== cur[cur.length - 1]!.seq + 1) { if (cur.length >= 2) runs.push({ trip, rows: cur }); cur = []; }
    cur.push(r);
  }
  if (cur.length >= 2) runs.push({ trip, rows: cur });
}
log(`${runs.length} corridor runs from ${rowsByTrip.size} rail trips touching the corridor`);

const calendar = [];
for await (const c of readZipCsv(ZIP, 'calendar.txt')) calendar.push(c);
const usedServices = new Set(runs.map((r) => trips.get(r.trip)!.service));
const calDates = [];
for await (const c of readZipCsv(ZIP, 'calendar_dates.txt')) if (usedServices.has(c.service_id!)) calDates.push(c);
const services = activeServices(calendar.filter((c) => usedServices.has(c.service_id!)), calDates, dates);

// ---------- OSM rail graph around the corridor ----------
const RAIL = new Set(['rail', 'narrow_gauge', 'light_rail']);
const allWays = [...readWays(PBF, (t) => RAIL.has(t.railway ?? ''))];
const coords = readNodeCoords(PBF, new Set(allWays.flatMap((w) => w.refs)));
const cs = CORRIDOR.stations.map((id) => stops.get(id)!);
const margin = 0.05;
const bbox = {
  w: Math.min(...cs.map((s) => s.lon)) - margin, e: Math.max(...cs.map((s) => s.lon)) + margin,
  s: Math.min(...cs.map((s) => s.lat)) - margin, n: Math.max(...cs.map((s) => s.lat)) + margin,
};
const inBox = (id: number) => { const c = coords.get(id); return !!c && c[0] >= bbox.w && c[0] <= bbox.e && c[1] >= bbox.s && c[1] <= bbox.n; };
const graph: RailGraph = buildRailGraph(allWays.filter((w) => w.refs.some(inBox)), coords);
log(`rail graph: ${graph.lon.length} nodes, ${graph.ea.length} edges`);

/** Platforms of each parent station (a trip may name the station itself instead of a platform). */
const platformsOf = new Map<string, Stop[]>();
for (const s of stops.values()) if (s.parent !== s.id && s.platform) (platformsOf.get(s.parent) ?? platformsOf.set(s.parent, []).get(s.parent)!).push(s);

/**
 * Track nodes a train could use at a stop: every node within 80 m of the platform (or, for a stop without
 * platform number, of any platform of the station), with its distance as snap penalty. Yard, spur and
 * industrial track get +100 m, so they are used only if nothing else fits. Routing then picks the track
 * that actually leads in the train's direction (a dead-end platform track only works towards its open end).
 */
function stopCandidates(stopId: string, gauge: number): Candidate[] {
  const s = stops.get(stopId)!;
  const points = s.platform ? [s] : [s, ...(platformsOf.get(s.parent) ?? [])];
  const best = new Map<number, number>();
  for (const p of points) for (const c of nodesNear(graph, p.lon, p.lat, 80, gauge)) {
    const penalty = graph.adj[c.node]!.some((e) => graph.costFactor[e]! <= 1.3) ? 0 : 100;
    best.set(c.node, Math.min(best.get(c.node) ?? Infinity, c.dist + penalty));
  }
  return [...best].map(([node, dist]) => ({ node, dist })).sort((a, b) => a.dist - b.dist).slice(0, 40);
}

// ---------- Routing (each leg calculated once, then cached) ----------
interface PairResult { from: string; to: string; gauge: number; path: RouteResult; problems: string[]; straight: number; minRun: number }
const minRun = new Map<string, number>();
for (const r of runs) for (let k = 1; k < r.rows.length; k++) {
  const key = `${r.rows[k - 1]!.stop}>${r.rows[k]!.stop}`;
  minRun.set(key, Math.min(minRun.get(key) ?? Infinity, r.rows[k]!.arr - r.rows[k - 1]!.dep));
}

/**
 * Route one leg. Without `startNode`, any track node near the departure platform may be used. With it,
 * the leg starts exactly where the previous leg of the same trip ended, so the train arrives and departs
 * at the same point. Cache key: start (stop or node) and destination stop.
 */
const legCache = new Map<string, PairResult | null>();
function leg(from: string, to: string, startNode?: number): PairResult | null {
  const key = `${startNode ?? from}>${to}`;
  if (legCache.has(key)) return legCache.get(key)!;
  let best: PairResult | null = null;
  const straight = haversine([stops.get(from)!.lon, stops.get(from)!.lat], [stops.get(to)!.lon, stops.get(to)!.lat]);
  for (const gauge of GAUGES) {
    const a = startNode !== undefined ? [{ node: startNode, dist: 0 }] : stopCandidates(from, gauge), b = stopCandidates(to, gauge);
    if (!a.length || !b.length) continue;
    const path = route(graph, a, b, gauge, { maxCost: straight * 4 + 5000 });
    if (!path || (best && best.path.cost <= path.cost)) continue;
    const mr = minRun.get(`${from}>${to}`) ?? Infinity;
    const problems = checkPath({ straight, length: path.length, minRunTime: mr, edgeGauges: path.edges.map((e) => graph.gauges[e]!) });
    best = { from, to, gauge, path, problems, straight, minRun: mr };
  }
  legCache.set(key, best);
  return best;
}
const name = (id: string) => `${stops.get(id)!.name} [${id.split(':').pop()}]`;

// ---------- Patterns → shapes with heights ----------
const terrain = new TerrainSampler({ userAgent: cfg.userAgent, cacheDir: 'data/cache/terrain', zoom: TERRAIN_ZOOM });
await terrain.init();

const stationIndex = new Map(CORRIDOR.stations.map((id, i) => [id, i]));
const network: NetworkFile = {
  v: 1, version: '', shapes: [], patterns: [],
  stations: CORRIDOR.stations.map((id) => { const s = stops.get(id)!; return { id, name: s.name, lon: s.lon, lat: s.lat }; }),
};
const patternOf = new Map<string, number>();
const shapeOf = new Map<string, number>();
const skippedRuns: string[] = [];
const runPattern = new Map<Run, number>();
let maxJoinGap = 0;
const below = new Map<string, number>();
const bigGaps = new Map<string, number>();

for (const r of runs) {
  const pkey = r.rows.map((x) => x.stop).join('>');
  if (patternOf.has(pkey)) { runPattern.set(r, patternOf.get(pkey)!); continue; }
  // Route leg by leg; each leg starts where the previous one ended (fallback: free choice at the platform).
  const legs: PairResult[] = [];
  for (let k = 1; k < r.rows.length; k++) {
    const from = r.rows[k - 1]!.stop, to = r.rows[k]!.stop;
    const prevEnd = legs.length ? legs[legs.length - 1]!.path.nodes.at(-1) : undefined;
    const l = (prevEnd !== undefined ? leg(from, to, prevEnd) : null) ?? leg(from, to);
    if (!l) break;
    legs.push(l);
  }
  if (legs.length !== r.rows.length - 1) { skippedRuns.push(pkey); continue; }
  // Concatenate the legs' nodes; remember where each stop lies.
  // Consecutive legs may end/start on different nodes at the same platform (e.g. parallel tracks a few
  // metres apart). The shape then simply connects them; the train covers that bit while braking.
  const pts: ProfilePoint[] = [];
  const stopPoint: number[] = [];
  for (const lg of legs) {
    const n0 = lg.path.nodes[0]!;
    const last = pts[pts.length - 1];
    if (last) {
      const gap = haversine([last.lon, last.lat], [graph.lon[n0]!, graph.lat[n0]!]);
      maxJoinGap = Math.max(maxJoinGap, gap);
      if (gap > 30) bigGaps.set(name(lg.from), Math.max(bigGaps.get(name(lg.from)) ?? 0, Math.round(gap)));
    }
    if (!last || last.lon !== graph.lon[n0] || last.lat !== graph.lat[n0]) pts.push({ lon: graph.lon[n0]!, lat: graph.lat[n0]!, flags: 0 });
    stopPoint.push(pts.length - 1);
    lg.path.nodes.slice(1).forEach((n, i) => pts.push({ lon: graph.lon[n]!, lat: graph.lat[n]!, flags: graph.flags[lg.path.edges[i]!]! }));
  }
  stopPoint.push(pts.length - 1);
  const skey = pts.map((p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  // Densify, keeping track of where the stops end up.
  const dens = densify(pts, 25);
  const rawDist: number[] = [0];
  for (let i = 1; i < pts.length; i++) rawDist.push(rawDist[i - 1]! + haversine([pts[i - 1]!.lon, pts[i - 1]!.lat], [pts[i]!.lon, pts[i]!.lat]));
  const stopDist = stopPoint.map((i) => Math.round(rawDist[i]! * 10) / 10);

  let shapeIdx = shapeOf.get(skey);
  if (shapeIdx === undefined) {
    const terrainH: number[] = [];
    for (const p of dens.pts) terrainH.push(await terrain.height(p.lon, p.lat));
    if (terrainH.some((h) => !Number.isFinite(h))) throw new Error('Terrain height missing on the corridor');
    const flags = dens.pts.map((p) => p.flags);
    let h = bridgeAndTunnelHeights(dens.dist, terrainH, flags, EDGE_TUNNEL | EDGE_BRIDGE);
    // Track grades change slowly, the ground surface does not (embankments, cuttings, mesh bumps):
    // averaging over 400 m removes the bumps but keeps real climbs.
    // (Where the line passes under a road bridge the terrain mesh rises over the bridge ramps; the
    // averaged track correctly stays below. So we do not force the track up to the ground.)
    h = smoothHeights(dens.dist, h, 400);
    for (let i = 0; i < h.length; i++) if (!(flags[i]! & EDGE_TUNNEL) && terrainH[i]! - h[i]! > 3) {
      const at = `${dens.pts[i]!.lat.toFixed(3)},${dens.pts[i]!.lon.toFixed(3)}`;
      below.set(at, Math.max(below.get(at) ?? 0, terrainH[i]! - h[i]!));
    }
    const tun: number[] = [];
    for (let i = 1; i < flags.length; i++) {
      if (flags[i]! & EDGE_TUNNEL && !(flags[i - 1]! & EDGE_TUNNEL)) tun.push(i - 1);
      if (flags[i]! & EDGE_TUNNEL && (i === flags.length - 1 || !(flags[i + 1]! & EDGE_TUNNEL))) tun.push(i);
    }
    shapeIdx = network.shapes.length;
    network.shapes.push({ c: encodeCoords(dens.pts.map((p) => [p.lon, p.lat])), h: encodeHeights(h), tun });
    shapeOf.set(skey, shapeIdx);
  }
  const patternIdx = network.patterns.length;
  network.patterns.push({ shape: shapeIdx, stops: r.rows.map((x) => stationIndex.get(stops.get(x.stop)!.parent)!), dist: stopDist });
  patternOf.set(pkey, patternIdx);
  runPattern.set(r, patternIdx);
}
log(`${network.patterns.length} stop patterns, ${network.shapes.length} shapes, ${terrain.downloads} terrain tiles downloaded (z${TERRAIN_ZOOM})`);
const legsAll = [...legCache.values()];
const failed = [...legCache].filter(([, p]) => !p).map(([k]) => k);
const flagged = new Map<string, PairResult>();
for (const p of legsAll) if (p && p.problems.length) flagged.set(`${p.from}>${p.to}`, p);
log(`${legCache.size} legs routed (${failed.length} without path), ${flagged.size} stop pairs flagged`);
for (const k of failed) console.log(`  NO PATH  ${k}`);
for (const p of flagged.values()) console.log(`  FLAGGED  ${name(p.from)} → ${name(p.to)}: ${p.problems.join('; ')}`);
log(`largest gap where two legs meet at a stop: ${maxJoinGap.toFixed(1)} m`);
log(`places where the smoothed track lies > 3 m below the ground outside tunnels: ${below.size}`);
for (const [at, m] of [...below].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`  ${m.toFixed(1)} m at ${at}`);
for (const [k, v] of bigGaps) console.log(`  GAP ${v} m at ${k}`);
if (skippedRuns.length) log(`${skippedRuns.length} patterns skipped because a leg has no path`);

network.version = `${CORRIDOR.name}-${new Date().toISOString().slice(0, 16)}`;
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'network.json'), JSON.stringify(network));

// ---------- Day files ----------
const lineIndex = new Map<string, number>();
for (const date of dates) {
  const active = services.get(date)!;
  const day: DayFile = { v: 1, date, network: network.version, lines: [], trips: [] };
  lineIndex.clear();
  for (const r of runs) {
    const info = trips.get(r.trip)!;
    if (!active.has(info.service) || !runPattern.has(r)) continue;
    const route = routes.get(info.route)!;
    const lkey = `${route.cat} ${route.name}`;
    if (!lineIndex.has(lkey)) { lineIndex.set(lkey, day.lines.length); day.lines.push({ name: route.name, cat: route.cat, type: route.type, kind: trainKind(route.type) }); }
    day.trips.push({
      id: r.trip, pattern: runPattern.get(r)!, line: lineIndex.get(lkey)!, num: info.num, headsign: info.headsign,
      first: r.rows[0]!.seq, t: r.rows.flatMap((x) => [x.arr, x.dep]),
    });
  }
  writeFileSync(join(OUT, `day-${date}.json`), JSON.stringify(day));
  log(`day ${date}: ${day.trips.length} trips on ${day.lines.length} lines`);
}

writeFileSync(join(OUT, 'path-checks.json'), JSON.stringify([...legCache].map(([key, p]) => p ? {
  from: name(p.from), to: name(p.to), gauge: p.gauge, lengthM: Math.round(p.path.length), straightM: Math.round(p.straight),
  ratio: +(p.path.length / p.straight).toFixed(2), maxKmh: Math.round((p.path.length / p.minRun) * 3.6), problems: p.problems,
} : { key, problems: ['no path'] }), null, 1));
log('done');
