import { addDays, decodeShape, type DayFile, type NetworkFile } from '@ls/shared';

export interface Network {
  file: NetworkFile;
  shapes: ReturnType<typeof decodeShape>[];
}

const DIR = '/data/m2';

/** Load the corridor network and unpack each shape (lon/lat, height, cumulative distance, tunnels). */
export async function loadNetwork(): Promise<Network> {
  const res = await fetch(`${DIR}/network.json`);
  if (!res.ok) throw new Error(`network.json: HTTP ${res.status}`);
  const file = (await res.json()) as NetworkFile;
  return { file, shapes: file.shapes.map(decodeShape) };
}

/**
 * Trip files for a Zurich service date and the day before. GTFS times can pass 24:00:00; those
 * trips still belong to the previous service day, so both files are needed at any moment.
 */
export async function loadDays(date: string): Promise<DayFile[]> {
  const dates = [addDays(date, -1), date];
  const files = await Promise.all(dates.map(async (d) => {
    const res = await fetch(`${DIR}/day-${d}.json`);
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(`day-${d}.json: HTTP ${res.status}`);
    return (await res.json()) as DayFile;
  }));
  return files.filter((f): f is DayFile => f !== undefined);
}
