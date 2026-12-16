/** "25:13:00" → seconds after the start of the service day (may be ≥ 86400). */
export function parseGtfsTime(t: string): number {
  const [h, m, s] = t.split(':').map(Number);
  if (h === undefined || m === undefined || s === undefined || [h, m, s].some(Number.isNaN)) throw new Error(`Bad GTFS time: ${t}`);
  return h * 3600 + m * 60 + s;
}

/** "20261216" → weekday index with Monday = 0 (GTFS calendar.txt column order). */
export function weekdayIndex(yyyymmdd: string): number {
  const d = new Date(Date.UTC(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6, 8)));
  return (d.getUTCDay() + 6) % 7;
}

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;

/**
 * Decide which service_ids run on the given dates.
 * calendar.txt gives a weekly pattern within a date range; calendar_dates.txt adds (1) or removes (2) single dates.
 */
export function activeServices(
  calendar: Iterable<Record<string, string>>,
  calendarDates: Iterable<Record<string, string>>,
  dates: string[],
): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>(dates.map((d) => [d, new Set<string>()]));
  for (const c of calendar) {
    for (const date of dates) {
      if (date < (c.start_date ?? '') || date > (c.end_date ?? '')) continue;
      if (c[DAYS[weekdayIndex(date)] as string] === '1') result.get(date)?.add(c.service_id ?? '');
    }
  }
  for (const cd of calendarDates) {
    const set = result.get(cd.date ?? '');
    if (!set) continue;
    if (cd.exception_type === '1') set.add(cd.service_id ?? '');
    else if (cd.exception_type === '2') set.delete(cd.service_id ?? '');
  }
  return result;
}
