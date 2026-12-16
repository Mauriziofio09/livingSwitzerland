# Dependencies

Rule: as few as possible, each with a reason and a checked license.

## Runtime

None yet. Deliberately written ourselves instead of adding a package:

| Instead of | We use | Why |
|---|---|---|
| a zip library | system `unzip -p`, streamed | stop_times.txt is 1.6 GB; streaming it line by line keeps memory flat |
| `protobufjs` / `gtfs-realtime-bindings` | `packages/shared/src/protowire.ts` (~90 lines) | reading the wire format is small and lets us see *every* header field, including unknown ones like `feed_version` |
| `osmium` / an OSM PBF package | `pipeline/src/lib/osmpbf.ts` + Node `zlib` | we only need rail ways and their node coordinates |
| GDAL (`ogr2ogr`) | the BAV GeoPackage (it is SQLite) + `sqlite3` | the BAV also publishes `.gpkg`, so the File Geodatabase is not needed |

## Development

| Package | Version | License | Why |
|---|---|---|---|
| typescript | 6.0 | Apache-2.0 | strict type checking. Pinned to 6.0 because typescript-eslint does not support TS 7 yet |
| vitest | 5.1 | MIT | unit tests |
| eslint, @eslint/js | 10 | MIT | linting |
| typescript-eslint | 8.76 | MIT | TypeScript rules for ESLint |
| @types/node | 26 | MIT | Node type definitions |

Planned (added when used, with license check): CesiumJS (Apache-2.0), Vite (MIT), Express (MIT), Playwright (Apache-2.0).
