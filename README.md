# Living Switzerland

Switzerland at night in 3D, with every train as a streak of light. Independent project, not affiliated with SBB.

Status: Milestone 2 (one line, Luzern – Olten, driven by the timetable) done.

## Getting started

### 1. Requirements

- Node.js **22.18 or newer** (Node 26 is used for development)
- pnpm (`npm install -g pnpm`, or `corepack enable` on Node 22)
- Enough disk space for the raw data: about **700 MB**

### 2. Install and configure

```sh
pnpm install
cp .env.example .env
```

The current version runs from the timetable alone, so no API key is needed. To verify the live feed later,
enter your key for `api.opentransportdata.swiss` as `OPENTRANSPORTDATA_API_KEY` in `.env`. Never commit it.

### 3. Download the source data

The `data/` directory is git-ignored and must be created locally. Download the two source files (about 20 min
on a slow connection; the User-Agent is required by the project's data-source rules):

```sh
mkdir -p data/raw

# GTFS timetable 2027 (≈130 MB)
curl -L -A "LivingSwitzerland/0.1 (+https://github.com/Mauriziofio09/livingSwitzerland)" \
  -o data/raw/gtfs_fp2027.zip \
  https://data.opentransportdata.swiss/en/dataset/timetable-2027-gtfs2020/permalink

# OpenStreetMap extract for Switzerland (≈554 MB)
curl -L -A "LivingSwitzerland/0.1 (+https://github.com/Mauriziofio09/livingSwitzerland)" \
  -o data/raw/switzerland-latest.osm.pbf \
  https://download.geofabrik.de/europe/switzerland-latest.osm.pbf
```

### 4. Generate the app data

```sh
# Lakes and glowing rail lines (≈30 s)
pnpm --filter @ls/pipeline build:landscape

# Luzern–Olten corridor: track routing, heights, day files (≈1 min, also fetches terrain tiles)
pnpm --filter @ls/pipeline build:corridor
```

This writes `data/build/rail-lines.json`, `data/build/water.json`, and `data/build/m2/`. By default the
corridor covers yesterday plus the following eight days, in `Europe/Zurich` service days.

### 5. Start the app

```sh
pnpm dev
```

Open **http://localhost:5173/**.

Useful URL parameters:

- `?view=<name>` — fixed camera (for example `overview`, `zurich`, `luzern`, `gotthard`, `lavaux`)
- `?t=HH:MM[:SS]&date=YYYYMMDD` — simulated time instead of the live clock
- `?speed=N` — run time N times faster
- `?debug=1` — frame rate and train statistics

Example: `http://localhost:5173/?view=luzern&date=20261216&t=07:05:30&speed=10`

### 6. Verify (optional)

```sh
pnpm check                              # lint + typecheck + tests
pnpm --filter @ls/pipeline verify:corridor  # every trip, second by second
pnpm build                              # production build into apps/web/dist
```

`pnpm screenshots`, `pnpm check:opening`, and `pnpm check:trains` need a Chromium browser installed for
Playwright (`pnpm exec playwright install chromium`) and the dev server running.

Data: © swisstopo · opentransportdata.swiss · © OpenStreetMap contributors
