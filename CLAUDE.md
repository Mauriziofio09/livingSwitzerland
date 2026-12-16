# Living Switzerland

Switzerland at night in 3D, every train a streak of light. The full brief is in `PROMPT.md`; this file holds
the working rules, commands and architecture. Keep it up to date.

## Priorities

- Looks and feel beat feature count. When in doubt, make the picture more beautiful.
- Work milestone by milestone (`PROMPT.md` §9). After each one: tests, screenshots (look at them), commit, push,
  short report, then **stop and wait for OK**.
- Never call something done that has not been run and looked at.
- If something fails after two serious attempts: stop, explain, offer two options.

## Rules

- **Secrets:** `OPENTRANSPORTDATA_API_KEY` lives only in `.env` (git-ignored). Never in Git, frontend, logs or screenshots.
  Scripts must never print it.
- **Live feed:** max 2 requests/min per key. Only one place in the backend polls it, every 35 s. The browser never calls it.
- **External requests:** always send `USER_AGENT` (from `.env`, default in `packages/shared/src/config.ts`; no personal
  email). On 429 back off exponentially (`pipeline/src/lib/http.ts`). On 403 stop, **except** swisstopo terrain
  tiles outside coverage, which answer 403 instead of 404 (see `docs/data.md`): use the layer's availability and
  never request tiles that do not exist.
- **No Cesium ion, no Cesium token.** Remove Cesium's default widgets but keep credits visible.
- **Credits always visible:** © swisstopo, opentransportdata.swiss, © OpenStreetMap contributors.
- **Honesty:** positions are calculated from timetable + delays, not GPS. Say so in the info panel. Never invent
  data to cover a missing source. Never show old delays as live.
- No SBB logo, fonts or official look. Note that this is an independent project.
- **Dependencies:** as few as possible. Every dependency has a reason and a checked license in `docs/dependencies.md`.
- **Code:** simple and readable; the owner is an apprentice developer. Explain hard parts (graph routing,
  interpolation, shaders, binary formats) in short comments.
- **Tests required** for position math, time handling (after midnight, DST), delay blending, feed version matching
  and path checks.
- All times are `Europe/Zurich`. GTFS times can exceed 24:00 and belong to the previous service day.
- The timetable year is config (`TIMETABLE_YEAR`), because the dataset name changes every December.

## Commands

```sh
pnpm install
pnpm check                 # lint + typecheck + tests
pnpm test                  # vitest only
pnpm --filter @ls/pipeline verify:route-types   # GTFS route_type table
pnpm --filter @ls/pipeline verify:day-stats     # rail trips per day, peak trains
pnpm --filter @ls/pipeline verify:osm           # OSM rail statistics
pnpm --filter @ls/pipeline verify:rt            # ONE live-feed request (needs key in .env)
pnpm --filter @ls/pipeline build:landscape      # OSM → data/build/rail-lines.json + water.json (~20 s)
pnpm --filter @ls/pipeline build:corridor [from] [days]  # M2 line → data/build/m2 (network, day files, path checks)
pnpm --filter @ls/pipeline verify:corridor [date]  # every trip second by second: no jumps/backwards, stops at platforms
pnpm --filter @ls/pipeline verify:trains          # 3 trains vs transport.opendata.ch (3 requests)
pnpm dev                   # web app on http://localhost:5173 (serves Cesium files and data/build)
pnpm build                 # production build into apps/web/dist
pnpm screenshots [url] [view…]   # GPU screenshots of named views → data/screenshots/
pnpm check:opening [url]   # behaviour check: opening drift, stop on input, reduced motion, phone/German
pnpm check:trains [url] [speed]  # browser check: trains only move forward, no page errors
```

URL parameters: `?view=<name>` (fixed camera, see `apps/web/src/scene/camera.ts`), `?debug=1` (fps, train stats),
`?t=HH:MM[:SS]` + `?date=YYYYMMDD` (simulated time), `?speed=N` (time runs N× faster).

Scripts are TypeScript run directly by Node (≥ 22.18 / 26, built-in type stripping). Therefore:
imports use `.ts` extensions, and only erasable TS syntax is allowed (no enums, no parameter properties, no namespaces).

## Architecture

```
apps/web          Vite + TypeScript + CesiumJS frontend
  src/scene       setup (terrain, relief imagery, moonlight), look.ts (ALL colours/mood values),
                  nightAir.ts (post-process: distance fog + night sky), camera.ts (views, opening shot)
  src/layers      rail.ts + railMaterial.ts (glowing lines, GLSL), water.ts (lakes),
                  trains.ts (pooled billboards + trail polylines, GLSL trail), stations.ts
  src/sim         clock.ts (simulated time, server offset), trains.ts (timetable → positions every frame)
  src/data        load.ts (network + day files)
  src/ui, src/i18n  nearly invisible HUD; every text in en.json/de.json
apps/server       Express API: /api/network, /api/day/:date, /api/live, /api/health (Milestone 2+)
packages/shared   Pure code used by both: config, protobuf wire reader, geo, time (Europe/Zurich, service days),
                  motion (effectiveStops, segmentMotion, tripProgress, pointAt, blendStep), formats (network/day files)
pipeline          Download, verify, filter, route on tracks, export
  src/lib         csv (streams GTFS out of the zip via `unzip -p`), http (polite fetch), osmpbf (OSM reader), gtfs-time,
                  railgraph + routing (turn-restricted Dijkstra), checks (path checks), terrain + quantized-mesh
                  (heights from swisstopo tiles), profile (densify, tunnel/bridge interpolation, smoothing)
  src/build       landscape.ts (M1), corridor.ts (M2)
  src/verify      Milestone 0 checks against the real data
data/             Downloads and generated files (git-ignored)
docs/             data.md (verified data facts), dependencies.md
```

Key data facts (details and numbers in `docs/data.md`):
- Rail = GTFS `route_type` 100–117. Swiss stops have `ch:1:sloid:` ids; foreign stops use UIC numbers.
- No `shapes.txt` → track geometry from OSM (`railway=rail|narrow_gauge|light_rail`), BAV network as cross-check.
- swisstopo terrain has oct-encoded vertex normals, no watermask (lakes come from OSM).
- Relief detail: swisstopo WMTS hillshade (`swissaltiregio` for the surroundings, `swissalti3d` inside CH).

Look decisions (Milestone 1):
- Cesium's ground atmosphere and sky are off; `nightAir.ts` draws fog and sky instead (full control, no grey wash).
- Fog distance and rail-line fade scale with camera height, so the overview and low views both work.
- Lakes are one flat colour: per-pixel lighting on ground primitives shows tile seams (dotted grid).
- No bloom yet: bloom is reserved for trains (Milestone 2+).

Train decisions (Milestone 2):
- Trains are drawn from the timetable every frame: head = `tripProgress(t)`, trail = the same function at
  `t − 60 s` (regional) / `t − 110 s` (long distance). Nothing is recorded.
- Never `remove()` from the train collections: Cesium destroys a polyline's (shared) material. Slots are hidden
  and reused.
- Trains float `lift + liftPerKm · distance` above the track, because distant terrain tiles are coarser.
- In tunnels only a faint billboard without depth test is shown ("through the mountain").
- Track heights: 400 m moving average of the terrain. Never force the track up to the ground: under road
  bridges the terrain mesh rises over the ramps.
- Tight minute-rounded runs: acceleration phase ≤ T/4 (peak ≤ 1.33× average speed).
