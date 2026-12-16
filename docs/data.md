# Data sources: verified facts

Checked on **2026-12-16** against the real data. Scripts are in `pipeline/src/verify/` and can be rerun.

## Summary of the VERIFY points

| # | Assumption in PROMPT.md | Result |
|---|---|---|
| 4.1 | Terrain has vertex normals? | ✅ **Yes.** Tiles contain the `oct-vertex-normals` extension (plus `metadata`). Cesium can light the terrain. |
| 4.2 | Rail = extended route types around 100 | ✅ Rail is **100–117** (10 values present). Details below. |
| 4.2 | RhB, zb and other narrow-gauge lines included | ✅ RhB, zb, MGB, MOB etc. appear under 103/106/107/109; rack railways under 116. |
| 4.2 | `shapes.txt` missing | ✅ **Correct, there is no `shapes.txt`.** Track geometry must come from OSM. |
| 4.3 | Live feed works with key, has `FeedVersion` | ✅ **Works** (HTTP 200, Brotli, 8.2 MB decoded). `FeedHeader` field 4 `feed_version = "20261210"` matches the static `feed_info.txt`. |
| 4.4 | OSM has rail with tunnel/bridge/gauge/service tags | ✅ Yes, well tagged. All named base and mountain tunnels exist. |

### Surprises (things that differ from the brief)

1. **Missing terrain tiles answer HTTP 403, not 404.** Outside the coverage area (e.g. Paris, or Milan at
   zoom 12) every tile request gets `403`. The rule "on 403, stop" would therefore stop on normal gaps.
   Plan: use the availability metadata in the tiles (`metadataAvailability: 10`) and never request a tile that
   is not listed. Stop only on a 403 for a tile that *is* listed as available. **Approved by the owner on 2026-12-16.**
2. **No watermask in the terrain.** Lakes need their own source (OSM water polygons or swisstopo vector data).
3. **About 1,190 trains run at once** at the weekday peak if foreign sections (TER, TGV in France) are counted.
   **About 750** if only trips with at least one Swiss stop are counted. That matches the "700 or more" assumption.
4. `agency_timezone` is `Europe/Berlin` for all agencies, not `Europe/Zurich`. The two zones have had identical
   rules since 1981, so times are the same. We still compute in `Europe/Zurich`.
5. `frequencies.txt` exists (102 KB) but contains **no rail trips** (only cable cars etc.), so we can ignore it.

## 4.1 Terrain (swisstopo)

`https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1/layer.json`:

```json
{"extensions":["metadata","octvertexnormals"],"format":"quantized-mesh-1.0","maxzoom":18,
 "metadataAvailability":10,"minzoom":0,"projection":"EPSG:4326","scheme":"tms",
 "tiles":["20250101/{z}/{x}/{y}.terrain?v={version}"],"version":"1.43646.0"}
```

- A tile over central Switzerland (z8/267/194, parsed by hand): 1,957 vertices, 3,801 triangles, heights 411–4,274 m,
  extension 1 (oct-vertex-normals, 2 bytes per vertex = 3,914 bytes) and extension 4 (metadata). No watermask (id 2).
- The server sends the extensions even if the `Accept` header doesn't ask for them (same bytes either way).
- Tile sizes over Zurich: z8 3.7 KB, z14 14.9 KB, z16 8.2 KB, z18 8.8 KB. Max zoom 18 exists.
- Coverage: Switzerland plus a margin (Konstanz z12 exists, Milan z10 exists but z12 does not, Paris nothing).
- Cache header: `cache-control: max-age=10800`, served by CloudFront.

## 4.2 Timetable (GTFS static 2027)

- Permalink redirects to `gtfs_fp2027_20261210.zip`. `feed_info.txt`: `feed_version = 20261210`,
  valid 2026-12-13 to 2027-12-11.
- Zip: **130 MB**, unpacked **2.02 GB**.

| File | Unpacked size |
|---|---|
| stop_times.txt | 1,607 MB (18.3 million rows) |
| trips.txt | 168 MB |
| transfers.txt | 147 MB |
| calendar_dates.txt | 81 MB |
| stops.txt | 13 MB |
| calendar.txt | 1.7 MB |
| routes.txt, agency.txt, frequencies.txt, feed_info.txt | < 0.2 MB each |
| **shapes.txt** | **does not exist** |

- Stop ids: Swiss stops are platform SLOIDs (`ch:1:sloid:88776:1:3`) with `Parent…` stations; foreign stops use
  UIC numbers (`8001093` Hamburg-Altona). Trip ids look like `.ojp-91-10-A.1.TA.1.j27`.

### Every route_type (`pnpm --filter @ls/pipeline verify:route-types`)

Trips counted over the whole year's calendar (one row per trip pattern, not per day).

| route_type | Meaning | routes | trips | route_desc | Example / top operators |
|---|---|---|---|---|---|
| **100** | Railway | 1 | 1 | ZUG | SNCF |
| **101** | High speed | 42 | 1,571 | TGV | SNCF, SBB |
| **102** | Long distance | 42 | 6,620 | IC, EC, ICE, RJX | SBB, SNCF, BLS |
| **103** | Inter-regional | 46 | 10,637 | IR | SBB, SOB, BLS, RhB, zb |
| **105** | Sleeper | 3 | 104 | NJ | SBB (Nightjet) |
| **106** | Regional | 355 | 34,459 | TER, R, RE, RB | SBB, SNCF, MBC, RhB, LEB |
| **107** | Tourist | 10 | 674 | PE | FART, zb, RhB, BLS, MOB (Glacier/Bernina Express) |
| **109** | Suburban (S-Bahn) | 185 | 48,574 | S, SN | SBB, BLS, Thurbo, AVA, FLP |
| **116** | Rack railway | 12 | 748 | CC | WAB, Jungfraubahn, Rigi, Gornergrat, Pilatus |
| **117** | Additional/special | 50 | 267 | EXT, AG | SBB, RhB, MGB, steam trains |
| 202 | National coach | 1 | 41 | CAR | Auto AG Uri |
| 401 | Metro | 2 | 6,847 | M | Lausanne M1/M2 |
| 700–715 | Bus types | 3,263 | 885,645 | B, EV, EXB, BN, BP, RUB | PostAuto … (EV = rail replacement bus) |
| 900 | Tram | 46 | 67,757 | T | BVB, VBZ, TPG |
| 1000 | Boat | 63 | 5,206 | BAT, FAE | lake ferries |
| 1300, 1303 | Cable car, lift | 304 | 52,360 | PB, GB, SL, ASC | |
| 1400 | Funicular | 54 | 13,632 | FUN | |
| 1500 | Taxi | 6 | 318 | TX | |

**Filter decision: rail = route_type 100–117** (103,655 trips in the year's patterns). Included on purpose:
- 116 rack railways (Jungfrau, Gornergrat, Rigi, Pilatus): they are trains on rails and very scenic.
- 117 extra/special trains.

Excluded: 401 Lausanne metro (urban, like trams: out of scope), 1400 funiculars, everything else.

### Rail trips per day (`verify:day-stats`)

"Swiss" = trip has at least one Swiss stop. "At once" = trips between first departure and last arrival.
The night values do not yet include the previous day's trips that run past 24:00, so the real night numbers are a bit higher.

| Service day | Rail trips (all) | Rail trips (Swiss) | Stop events (Swiss) | Run past 24:00 | Peak at once (Swiss) |
|---|---|---|---|---|---|
| Wed 2026-12-16 | 19,794 | **15,570** | 173,327 | 530 | **749** (16:49) |
| Sat 2026-12-19 | 17,275 | 14,613 | 166,297 | 626 | 706 |
| Sun 2026-12-20 | 16,073 | 13,878 | 156,608 | 510 | 690 |

Weekday trains running at hh:30 (Swiss): 05:30 → 347, 07:30 → 635, 12:30 → 592, 17:30 → 644, 21:30 → 465, 23:30 → 385.
The morning rush is visible: 31 trains at 04:30, 590 at 06:30.

- Latest time in the file: **34:31** (service day + 10.5 h).
- 71.5 % of rail stops have arrival = departure (the "short assumed stop" rule in §5 matters a lot).
- Rail stop events in the whole file: 1.17 million out of 18.3 million rows.

## 4.3 Live delays (GTFS Realtime)

Checked with the key on 2026-12-16 around 11:45 (two requests, 60 s apart; raw sample saved as `data/gtfs-rt-sample.pb`).

- `GET https://api.opentransportdata.swiss/la/gtfs-rt`: **HTTP 200** in about 1 s, no redirect,
  `content-type: application/x-protobuf`, `content-encoding: br`, **8.2 MB decoded**. Without a key: `401`.
- `FeedHeader`: `gtfs_realtime_version "2.0"`, `incrementality 0` (FULL_DATASET), `timestamp`, and
  **field 4 `feed_version = "20261210"`**, the same as the static `feed_info.txt`. So version matching works.
  A protobuf library would need a current `.proto` file for this field; our own wire reader sees it anyway.
- Content: **13,280 trip updates**, 164,248 stop time updates, 296,514 delay values. **No vehicle positions, no alerts.**
  The feed covers all modes; **2,179** of the trip updates are for rail trips.
- Trip `schedule_relationship`: 12,639 scheduled, **394 added**, **247 cancelled**.
- **Trip id matching: 12,886 of 13,280 (97.0 %) exist in the static `trips.txt`.** The 394 that don't are
  exactly the 394 *added* trips. They use another id format
  (`ojp:91001:D:H:j27.85:11_31661_ch:1:sjyid:100001:31661-604_20261216`) and have no static trip to match,
  so their stops and times must come from the feed itself. Every scheduled and cancelled trip matched: 100 %.
- `start_date` is set on every trip (13,277 × today, 3 × tomorrow). TripDescriptor fields used: 1 trip_id,
  2 start_time, 3 start_date, 4 schedule_relationship, 5 route_id, and **field 8 on 13,033 trips. Field 8 is not
  in the standard spec, and we don't know yet what it means.**
- Delays per stop event: < −1 min 21 · ±1 min 216,077 · 1–3 min 64,036 · 3–10 min 15,236 · 10–30 min 1,088 ·
  ≥ 30 min 56. Maximum 4,518 s (75 min).

## 4.4 Track geometry

### OpenStreetMap (Geofabrik `switzerland-latest.osm.pbf`, 554 MB)

Read with our own PBF reader in 16 s. Lengths are **track km** (a double-track line counts twice).

| Tag | km |
|---|---|
| railway=rail | 9,811 |
| railway=narrow_gauge | 1,953 |
| railway=light_rail | 13 |
| no `service` tag (main lines) | 7,993 |
| service=yard / siding / spur / crossover | 1,729 / 992 / 954 / 108 |
| tunnel=yes | 911 |
| bridge=yes / viaduct | 172 / 26 |
| gauge=1435 / 1000 / 800 / 1000;1435 / missing | 9,769 / 1,838 / 71 / 40 / 19 |
| has `layer` | 1,197 |
| has `railway:preferred_direction` | 571 |

50,694 ways, 404,547 nodes. Dropping `service=yard|siding|spur` removes about 3,700 km of track we don't need.
The tunnel name is often in `tunnel:name`, not `name`. Found: Gotthard-Basistunnel and Gotthard-Scheiteltunnel,
Lötschberg-Basistunnel and Lötschbergtunnel, Ceneri (both tubes), Simplontunnel, Vereinatunnel, Albulatunnel II.
The track gauge is tagged almost everywhere (19 km missing), so a "no gauge jump" rule is possible.

### BAV rail network (cross-check)

The `.gdb.zip` needs GDAL, which is not installed. The same data exists as **GeoPackage** (SQLite):
`https://data.geo.admin.ch/ch.bav.schienennetz/schienennetz/schienennetz_2056_de.gpkg` (26 MB, status 2026-10-25).

- `Netzsegment`: 3,486 centre-line segments with start and end nodes, gauge (`Spurweite`), number of tracks,
  electrification and operator. 3D line strings (with height) in EPSG:2056.
- `Netzknoten`: 3,250 operating points with number and name. These could help to snap stations.
- **5,868 route km**: 1435 mm 4,132; 1000 mm 1,651; 800 mm 57; mixed 24.
  This **includes tram networks** (VBZ, BVB, TPG, BLT …), so they must be filtered out if we use it.

## Landscape layers (Milestone 1)

Built by `pnpm --filter @ls/pipeline build:landscape` from the OSM extract (about 20 s):

| File | Content | Raw | Brotli |
|---|---|---|---|
| rail-lines.json | 23,916 main rail ways (no yard/siding/spur/crossover, no industrial/military) merged into 14,032 chains, simplified to 3 m | 0.95 MB | 0.30 MB |
| water.json | 269 lakes/reservoirs/rivers ≥ 0.15 km², simplified to 12 m, islands as holes | 0.39 MB | 0.14 MB |

All 931 water multipolygons closed. Lake areas match the official ones (Léman 574 km², Bodensee 532 km²,
Lac de Neuchâtel 213 km², Lago Maggiore 211 km²).

Relief images (swisstopo WMTS, Web Mercator): `swissaltiregio-reliefschattierung_multidirektional` covers
Switzerland plus surroundings (detail up to about z13); `swissalti3d-reliefschattierung` covers Switzerland
only, with detail up to z17+.

First load of the web app without terrain: JS 0.80 MB + rail 0.30 MB + water 0.14 MB + font 0.05 MB ≈ **1.3 MB Brotli**.

## Milestone 2: one line (Luzern – Olten)

Built by `pnpm --filter @ls/pipeline build:corridor` (about 30 s, terrain tiles cached in `data/cache/terrain`).

**Trips.** 18 stations (GTFS parent stations, e.g. Luzern `Parentch:1:sloid:5000`, Olten `…:218`). A trip's
consecutive stops inside this set form a *run*; trips that leave the corridor are clipped (trains appear and
disappear at its edges). 4,478 runs from 13,953 rail trips touching the corridor; on 16 Dec 2026 **469 runs on
12 lines**: S1 81, S29 80, S9 78, S23 76, RE24 40, IR15 36, IR27 33, IR26 21, IC21 16, S99 5, EC 2, IR 1.

**Stops in GTFS are not always platforms.** Some trips name the station itself (e.g. `ch:1:sloid:2008`, at the
station building, 95 m from the track) or a platform without `platform_code` (Rothenburg `…:2020:0:87771`).
Such stops snap to the tracks of *all* platforms of that station.

**Routing.** OSM rail graph in the corridor box (20,601 nodes, 21,052 edges, service tracks included but
penalised). Each leg starts at the node where the previous leg ended, so a train arrives and departs at the
same point (join gap 0.0 m). A dead-end platform track only works towards its open end, so the router chooses
among all track nodes within 80 m of the platform (yard/spur +100 m penalty). 322 legs, **0 without a path**.

**Path checks** (`data/build/m2/path-checks.json`): 10 stop pairs flagged, all *Emmenbrücke/Gersag ↔
Rothenburg Station*, detour 1.7–1.9× the straight line. **Checked by hand, correct:** the line runs north
from Emmenbrücke through Emmenbrücke Gersag and Emmenbrücke Kapf (1.5 km north of the straight line) and
only then turns west to Rothenburg. The non-stop path Emmenbrücke → Rothenburg (5,507 m) equals the sum of
the S1 legs through those two stations (1,003 + 2,157 + 2,346 = 5,506 m): same track, no shortcut through a
yard. Max needed speed on those legs 68 km/h.

**Heights.** swisstopo terrain at z15 (148 tiles), sampled every 25 m; tunnels and bridges interpolated
between their ends, then a 400 m moving average (120 m left 20–35 ‰ bumps from embankments and cuttings).
Steepest 100 m afterwards: **25 ‰** (near Luzern). Outside tunnels the track lies > 3 m below the terrain mesh
at 4 places, all **under road bridges** (Schötzerstrasse near Wauwil, Steinrain near Aarburg), where the mesh
rises over the bridge ramps; that is correct.

**Timing.** Times are minute-rounded. Runs too tight for 0.5 m/s² now accelerate harder (accelerating and
braking take at most a quarter of the run each), so the peak speed is at most 1.33× the average. Before, the
triangle fallback sent an S1 at 255 km/h between Sempach and Nottwil (5.08 km, 3 min incl. an assumed stop).
Fastest step now: 171 km/h (same S1 run).

**Proof** (`verify:corridor`, 16 Dec 2026): 469 trips, 747,169 one-second samples through the same functions
the browser uses: no backwards movement, no jump, every train stands exactly at its platform during every one
of the 672 timetabled dwells. In the browser (`check:trains`, 10× and 120×): nothing moves backwards, no
page errors, trains pass through the Luzern tunnels.

**Independent comparison** (`verify:trains`, transport.opendata.ch, 16 Dec 2026): every stop matches, and our
simulation has the train standing at the platform at the published departure times.

| Train | Stops compared | Result |
|---|---|---|
| IR27 2460 Luzern → Olten (→ Basel SBB) | 4 | all match |
| RE24 4710 Luzern → Olten | 11 | all match |
| S1 21120 Sursee → Luzern (→ Baar) | 9 | all match |

**Sizes.** network.json 1.6 MB raw / 25 KB Brotli (109 shapes, many overlapping: share legs in M3);
day file 80 KB / 8 KB Brotli.

## Credits

© swisstopo · opentransportdata.swiss · © OpenStreetMap contributors (ODbL) · Rail network: Federal Office of Transport (BAV).
