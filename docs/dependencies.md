# Dependencies

Rule: as few as possible, each with a reason and a checked license.

## Runtime (browser)

| Package | Version | License | Why |
|---|---|---|---|
| cesium | 1.148 | Apache-2.0 | 3D globe that reads swisstopo's quantized-mesh terrain directly. Used without Cesium ion and without a token |
| @fontsource-variable/inter | 5.3 | OFL-1.1 | Inter, a clean grotesque with tabular numbers, self-hosted (no Google Fonts request) |

Deliberately written ourselves instead of adding a package:

| Instead of | We use | Why |
|---|---|---|
| a zip library | system `unzip -p`, streamed | stop_times.txt is 1.6 GB; streaming it line by line keeps memory flat |
| `protobufjs` / `gtfs-realtime-bindings` | `packages/shared/src/protowire.ts` (~90 lines) | reading the wire format is small and lets us see *every* header field, including unknown ones like `feed_version` |
| `osmium` / an OSM PBF package | `pipeline/src/lib/osmpbf.ts` + Node `zlib` | we only need rail ways and their node coordinates |
| GDAL (`ogr2ogr`) | the BAV GeoPackage (it is SQLite) + `sqlite3` | the BAV also publishes `.gpkg`, so the File Geodatabase is not needed |
| `vite-plugin-cesium` | 30 lines in `apps/web/vite.config.ts` | serves/copies Cesium's static files; nothing else needed |
| Turf / a geometry library | `pipeline/src/lib/geometry.ts` | only simplification, ring assembly and area are needed |

## Development

| Package | Version | License | Why |
|---|---|---|---|
| typescript | 6.0 | Apache-2.0 | strict type checking. Pinned to 6.0 because typescript-eslint does not support TS 7 yet |
| vitest | 5.1 | MIT | unit tests |
| eslint, @eslint/js | 10 | MIT | linting |
| typescript-eslint | 8.76 | MIT | TypeScript rules for ESLint |
| @types/node | 26 | MIT | Node type definitions |
| vite | 8.4 | MIT | dev server and production build for the frontend |
| playwright | 1.66 | Apache-2.0 | screenshots and behaviour checks in a real (GPU) Chromium |

Planned (added when used, with license check): Express (MIT).

## External services used at runtime (no package)

| Service | Use | Terms |
|---|---|---|
| `3d.geo.admin.ch` terrain | quantized-mesh terrain with normals | free incl. commercial, credit © swisstopo, fair use |
| `wmts.geo.admin.ch` hillshade | `swissaltiregio-reliefschattierung_multidirektional`, `swissalti3d-reliefschattierung` | same as above |

## External services used only by verification scripts

| Service | Use | Terms |
|---|---|---|
| `transport.opendata.ch` | `verify:trains`: three stationboard requests to compare three trains with an independent timetable source (search.ch data) | free, fair use, sends our generic User-Agent |
