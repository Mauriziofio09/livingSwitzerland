# Living Switzerland: build prompt

You are building **Living Switzerland**, a web app that shows Switzerland at night in 3D, with every train moving across it as a streak of light.

Repo: https://github.com/Mauriziofio09/livingSwitzerland.git

Read this whole file before you write any code. Work through the milestones in order. Stop after each one and wait for my OK.

---

## 1. The goal

Someone opens the link and says "that looks insanely good" within three seconds, before touching anything.

2D and 3D Swiss train maps already exist. This one wins on **looks and feel**, not on the number of features. When you have to choose between one more feature and a more beautiful picture, choose the picture.

### Signature features

1. **Night view:** dark Alps, glowing rail lines, trains as streaks of light with fading trails.
2. **Ride along:** click a train and the camera follows it through the valleys.
3. **Pulse of the day:** 24 hours in 30 seconds. The country wakes up, peaks and goes quiet.
4. **Delay colors:** trains shift towards red as they get later.
5. **Tunnels:** trains stay faintly visible through the mountain.

### Out of scope for version 1

Buses, trams, boats, route planning, ticket links, user accounts, comments, native apps.

---

## 2. Before you start

1. If the current folder is not the repo, clone it. If the repo already has files, read them first and do not overwrite anything without asking.
2. Check which tools are installed (Node, Docker, Git) and tell me if something is missing.
3. Create a `CLAUDE.md` with the project rules from this file, the commands and the architecture, and keep it up to date.
4. Facts in section 4 marked **VERIFY** are assumptions. Check them against the real data in Milestone 0 and tell me if one is wrong. Never invent fake data to hide a missing source.

---

## 3. Tech stack

| Part | Choice | Why |
|---|---|---|
| Frontend | Vite + TypeScript (strict) | Light and fast, no framework needed for one full-screen scene |
| 3D | CesiumJS | Loads swisstopo's quantized-mesh terrain directly |
| Backend | Node.js + Express + TypeScript | Keeps the API key secret and shares one data fetch with all visitors |
| Storage | SQLite plus prebuilt compact files | No separate database server |
| Tests | Vitest, Playwright for screenshots | |
| Deployment | Docker Compose | My Hetzner server already runs Docker Compose |

Do not use Cesium ion and do not require a Cesium token. Remove Cesium's default UI widgets, but keep all required credits visible.

### Structure

```
/apps/web         Vite frontend
/apps/server      Express API
/packages/shared  Types, position math, time handling (used by both)
/pipeline         Scripts: download, filter, route on tracks, export
/data             Downloads and generated files (in .gitignore)
/docs             Data sources, decisions
```

---

## 4. Data sources

### 4.1 Terrain: swisstopo

- Base URL for Cesium: `https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1/`
- Metadata: `https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1/layer.json`
- Format: Cesium Quantized Mesh, EPSG:4326, TMS scheme. Load with `CesiumTerrainProvider.fromUrl`.
- **VERIFY** whether vertex normals are available. If not, find another way to shade the mountains, because flat black terrain will look dead.
- Free to use, including commercially, with the credit "© swisstopo".
- Fair use applies. No bulk downloads. In scripts, send a `User-Agent` with the app name and a contact. On HTTP 429, wait and retry with exponential backoff. On 403, stop.

### 4.2 Timetable: GTFS Static

- Page: `https://data.opentransportdata.swiss/dataset/timetable-2027-gtfs2020`
- Download (follow redirects): `https://data.opentransportdata.swiss/en/dataset/timetable-2027-gtfs2020/permalink`
- The 2027 timetable has been valid since 13 December 2026. Put the year in the config, because the dataset name changes every December.
- The file covers **all** Swiss public transport and is very large. Stream it. Never load `stop_times.txt` into memory as a whole.
- Keep rail only. **VERIFY** the route types in `routes.txt`. I expect extended GTFS codes in the 100 range. Print every type with its count and an example before you decide on the filter. Include narrow-gauge railways such as RhB and zb.
- **VERIFY** whether `shapes.txt` exists and is usable. Assume it is not, and see 4.4.
- Credit: opentransportdata.swiss must be named as the source.

### 4.3 Live delays: GTFS Realtime

- Endpoint: `GET https://api.opentransportdata.swiss/la/gtfs-rt` (no trailing slash)
- Headers:
    - `Authorization: Bearer <key>`
    - `User-Agent: <app name and contact>` (required)
    - `Accept-Encoding: br, gzip, deflate`
- Follow redirects. The response is Protocol Buffers. `?format=JSON` exists for testing only.
- **Hard limit: 2 requests per minute per key**, as a sliding window. The feed is cached for 30 seconds. Poll every 35 seconds, from **one** place in the backend. The browser never calls this API.
- The feed contains trip updates (delays, cancellations, changed routes). It contains **no GPS positions**. All positions are calculated.
- **Version trap:** trip IDs can change between static versions. New static files appear on Mondays and Thursdays between 9 and 10, and the realtime feed switches to the new version at 15:00 that day, sometimes later. The feed header's `FeedVersion` names the matching static version. Keep at least the last two static versions and always use the matching one. If your protobuf library does not know that field, update the `.proto` file.
- If the key is missing or the feed is down, keep running on the timetable and show "Timetable only" in the UI. Never show old delays as if they were live.

### 4.4 Track geometry

Trains must follow the real track. Straight lines between stations are not acceptable.

- Use the OpenStreetMap extract for Switzerland from Geofabrik. Keep `railway=rail`, `narrow_gauge` and `light_rail`, including the `tunnel`, `bridge`, `layer`, `gauge` and `service` tags. Skip yards and sidings where possible.
- Build a graph, snap stations to it, and find the path between every pair of consecutive stops. Calculate each stop pair once and cache it.
- Merge paths into one shape per stop pattern, so thousands of trips share a few hundred shapes.
- Credit: "© OpenStreetMap contributors" (ODbL).
- Backup and cross-check: the official rail network from the Federal Office of Transport, in EPSG:2056: `https://data.geo.admin.ch/ch.bav.schienennetz/schienennetz/schienennetz_2056_de.gdb.zip`

Check every path:

- Flag it if it is much longer than the straight line between the stops.
- Flag it if the timetable would need more than 250 km/h.
- Trains must not jump between standard and narrow gauge.
- Look at these by hand: Gotthard base tunnel against the old mountain line, Lötschberg base tunnel against the mountain line, and the Mattstetten–Rothrist high-speed line against the old line via Burgdorf.

International trains: show them only inside the area that has track data, and fade them in and out at the edge.

### 4.5 Height along the track

- Pre-calculate a height for every shape point and store it. The browser must not sample terrain for every train on every frame.
- Heights must match the terrain that is drawn, so sample the same source at a fixed zoom level and cache the result.
- **Tunnel trap:** terrain height inside a tunnel is the mountain top, which would send the train over the summit. For tunnel sections, interpolate between the heights of the two portals. Do the same for bridges between their two ends.
- Smooth the height profile so trains do not shake.

---

## 5. How trains move

Put this in `/packages/shared` as pure functions with tests. It is the heart of the project.

- `position(trip, time, delays)` returns location, height, heading, speed, status and progress.
- Between two stops, move along the shape by distance. Ease out of and into stations instead of moving at constant speed.
- At a stop, the train stands still between arrival and departure. If both times are equal, use a short assumed stop without breaking the next section.
- Apply predicted times per stop. If a stop has no prediction, carry the last known delay forward.
- When new delay data arrives, blend to the new position over a few seconds. A train must never teleport or move backwards.
- Handle cancelled trips and skipped stops.
- All times are `Europe/Zurich`. GTFS times can go past `24:00:00` and belong to the previous service day, so load yesterday's trips too. Handle daylight saving time changes correctly.
- Use server time with an offset, not the visitor's clock.
- **Trails are calculated, not recorded:** get them from the same function at `time - x`. That keeps them correct when time is sped up or the visitor jumps in time.

---

## 6. API

| Route | Returns |
|---|---|
| `GET /api/network` | Shapes with heights, stations. Versioned, cached for a long time |
| `GET /api/day/:date` | Stop patterns and trips for one service day, compact |
| `GET /api/live` | Delays and cancellations, data age, feed version, server time |
| `GET /api/health` | Status of timetable, live feed and last pipeline run |

- The browser loads the day once, calculates positions itself, and fetches `/api/live` about every 30 seconds.
- Use compact formats (numeric IDs, delta-encoded coordinates) and Brotli. Measure the real sizes and report them. Aim for less than 5 MB compressed for the first load, without terrain.
- Update the timetable automatically, without downtime. If a new version fails its checks, keep the old one and log the error.

---

## 7. Look and feel

**Mood:** flying over the Alps on a clear night, with the railway as the country's nervous system. Calm, precise, a bit magical. Not a dashboard, not a neon gaming look.

| Element | Direction |
|---|---|
| Background | Near-black with a blue tint, `#05080F` |
| Terrain | Dark slate, ridges caught by soft moonlight, light fog in the distance |
| Rail lines | Thin, dim, cool blue-grey, always quieter than the trains |
| Long-distance trains | Warm white, longest trail |
| Regional trains and S-Bahn | Soft ice blue, shorter trail |
| Delay | On time keeps its own color, from 3 min amber, from 10 min red, blended smoothly |
| Glow | Subtle bloom on trains only. If everything glows, nothing does |
| Lakes | Slightly lighter than the land, so people recognize the country |
| Stations | Tiny dots. Names appear only when zoomed in, major hubs first |

- Delay must not depend on color alone. Show minutes as text in the train panel.
- Typography: one clean grotesque in Swiss style, self-hosted, with tabular numbers for times.
- The interface is nearly invisible: a small clock, a train counter, a time control, search. Everything else appears only when needed. Hide all of it after a few seconds without input.
- **Opening shot:** start on a slow camera drift over the Alps towards the Mittelland while the trains fade in. Any input takes over at once.
- Respect `prefers-reduced-motion`.
- The UI is in English with a German switch. Put all text in translation files from the start.
- Do not use the SBB logo, SBB fonts or anything that looks like an official SBB product. Add a small note that this is an independent project.

---

## 8. Performance

- About 700 or more trains can run at the same time. Do **not** use Cesium's Entity API for trains. Use primitive collections or your own batched primitive.
- Target: 60 fps on a MacBook Pro, at least 30 fps on a recent iPhone.
- Add automatic quality levels (bloom, trail length, terrain detail, pixel ratio) that step down when the frame rate drops.
- Pause rendering when the tab is hidden, and recover correctly when it comes back.
- Add a debug overlay with `?debug=1`: fps, active trains, draw calls, data age, feed version.

---

## 9. Milestones

After each milestone: run the tests, take screenshots and look at them yourself, commit with a clear message, push, then tell me in a few sentences what works, what does not, and what I should look at. Then **stop and wait**.

### Milestone 0: Check the ground
- Set up the repo, `CLAUDE.md`, `.gitignore`, `.env.example`, linting and tests.
- Check every **VERIFY** point with real data and write the results to `docs/data.md`.
- **Done when:** I have a short report with real numbers: route types, rail trips per day, file sizes, and whether the live feed works with my key.

### Milestone 1: The night landscape
- Terrain, lighting, fog, lakes, camera, opening shot, rail lines glowing on the terrain.
- **Done when:** a screenshot without a single train already looks good enough to post.

### Milestone 2: One line, perfect
- Luzern – Sempach-Neuenkirch – Sursee – Olten, with all trains on it, driven by the timetable.
- Track routing, heights, easing, trails, stops.
- **Done when:** trains follow the track through every curve, stop at the right stations at the right time, and never jump. Compare three trains with the official timetable and show me the result.

### Milestone 3: All of Switzerland, live
- All rail trips, automatic timetable updates, live delays, delay colors, tunnels, fallback to timetable only.
- **Done when:** the frame rate targets hold with all trains, and five random trains match the official delays to within about a minute.

### Milestone 4: Ride along
- Click or tap a train: panel with line, destination, next stop, delay, speed. Start the ride with one button.
- Cinematic follow camera with smooth turns that never goes into the mountain. In tunnels, switch to a view where you can still see the train.
- Search for a train or station. Share link to a train or view.
- **Done when:** riding through the Gotthard and along Lake Geneva feels like a film shot.

### Milestone 5: Pulse of the day
- Time control: live, pause, speed, jump to any time. One button plays 24 hours in 30 seconds.
- Moonlight and sky follow the time of day. The night look stays dominant.
- Clean recording mode without UI, in 16:9 and 9:16, for video clips.
- **Done when:** the 30 seconds run smoothly and you can clearly see the morning rush.

### Milestone 6: Online
- Docker Compose setup for my server, on a subdomain of `battle-isle.app`. Ask me for the subdomain and how my reverse proxy is set up. Do not guess, and do not touch other projects on the server.
- Mobile layout, loading screen, error states, social preview image, sources page, README with screenshots.
- Compression, cache headers, basic rate limiting, health check, automatic restart.
- **Done when:** it runs at the public URL, works on my iPhone, and survives a restart of the server.

---

## 10. Rules

- **Secrets:** the API key lives only in `.env`, never in Git, the frontend, logs or screenshots. Add `OPENTRANSPORTDATA_API_KEY=` to `.env.example`. I will enter the key myself.
- **Credits** always visible in the app: © swisstopo, opentransportdata.swiss, © OpenStreetMap contributors.
- **Honesty:** say in the info panel that positions are calculated from timetable and delay data, not GPS.
- **Tests:** required for position math, time handling (after midnight, daylight saving time), delay blending, feed version matching and path checks.
- **Dependencies:** as few as possible. Give a reason for each one, and check its license.
- **Code:** simple and readable. I am an apprentice application developer and want to understand it, so explain the difficult parts (graph routing, interpolation, shaders) in short comments.
- **Problems:** if something does not work after two serious attempts, stop, explain it and give me two options.
- **Never call something done that you have not run and looked at.**

---

## Start now

Begin with Milestone 0. First give me a short plan and any questions that block you, then get going.
