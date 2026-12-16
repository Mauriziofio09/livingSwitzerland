/** Settings shared by pipeline and server. Values come from the environment (.env). */
export interface AppConfig {
  /** Timetable year, e.g. 2027. The GTFS dataset name changes every December. */
  timetableYear: number;
  /** Sent with every request to an external service. */
  userAgent: string;
}

export const DEFAULT_USER_AGENT =
  'LivingSwitzerland/0.1 (+https://github.com/Mauriziofio09/livingSwitzerland)';

export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const year = Number(env.TIMETABLE_YEAR ?? '2027');
  if (!Number.isInteger(year) || year < 2020) throw new Error(`Bad TIMETABLE_YEAR: ${env.TIMETABLE_YEAR}`);
  return { timetableYear: year, userAgent: env.USER_AGENT?.trim() || DEFAULT_USER_AGENT };
}

/** URL that redirects to the current GTFS zip of the given timetable year. */
export function gtfsPermalink(year: number): string {
  return `https://data.opentransportdata.swiss/en/dataset/timetable-${year}-gtfs2020/permalink`;
}
