/**
 * VERIFY: what rail data does the Geofabrik Switzerland extract contain?
 * Counts ways and km per railway type, service tag, tunnel/bridge share and gauges.
 * Usage: node pipeline/src/verify/osm-rail.ts data/raw/switzerland-latest.osm.pbf
 */
import { haversine } from '@ls/shared';
import { readNodeCoords, readWays, type OsmWay } from '../lib/osmpbf.ts';

const path = process.argv[2] ?? 'data/raw/switzerland-latest.osm.pbf';
const RAIL = new Set(['rail', 'narrow_gauge', 'light_rail']);

const t0 = Date.now();
const ways: OsmWay[] = [...readWays(path, (t) => RAIL.has(t.railway ?? ''))];
const wanted = new Set(ways.flatMap((w) => w.refs));
console.log(`pass 1 (ways): ${ways.length} rail ways, ${wanted.size} nodes, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
const coords = readNodeCoords(path, wanted);
console.log(`pass 2 (nodes): ${coords.size}/${wanted.size} coordinates found, ${((Date.now() - t0) / 1000).toFixed(0)} s`);

const km = new Map<string, number>();
const add = (k: string, v: number) => km.set(k, (km.get(k) ?? 0) + v);
for (const w of ways) {
  let len = 0;
  for (let i = 1; i < w.refs.length; i++) {
    const a = coords.get(w.refs[i - 1]!), b = coords.get(w.refs[i]!);
    if (a && b) len += haversine(a, b) / 1000;
  }
  const t = w.tags;
  add(`railway=${t.railway}`, len);
  add(`  service=${t.service ?? '(none = main line)'}`, len);
  if (t.tunnel && t.tunnel !== 'no') add(`tunnel=${t.tunnel}`, len);
  if (t.bridge && t.bridge !== 'no') add(`bridge=${t.bridge}`, len);
  add(`gauge=${t.gauge ?? '(missing)'}`, len);
  add(`usage=${t.usage ?? '(missing)'}`, len);
  if (t['railway:preferred_direction']) add('has railway:preferred_direction', len);
  if (t.layer) add('has layer', len);
}
for (const [k, v] of [...km].sort((a, b) => b[1] - a[1])) if (v > 5) console.log(`${k.padEnd(40)} ${v.toFixed(0).padStart(6)} km`);
const tunnelName = (w: OsmWay) => w.tags['tunnel:name'] ?? w.tags.name ?? '';
const tunnels = ways.filter((w) => w.tags.tunnel === 'yes' && tunnelName(w));
for (const n of ['Gotthard', 'Lötschberg', 'Ceneri', 'Vereina', 'Simplon', 'Albula']) {
  console.log(`tunnel ways named *${n}*: ${[...new Set(tunnels.filter((w) => tunnelName(w).includes(n)).map((w) => `${tunnelName(w)} [${w.tags.gauge}]`))].slice(0, 4).join(', ') || 'NONE'}`);
}
