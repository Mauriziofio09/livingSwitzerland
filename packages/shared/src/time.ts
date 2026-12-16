/**
 * Time handling. Everything is Europe/Zurich, computed with the built-in Intl API (no library).
 *
 * GTFS rule: stop times are seconds after "noon minus 12 hours" of the service day. On normal days that is
 * local midnight. On the two daylight-saving days it is not: in spring "noon − 12 h" is 23:00 of the
 * previous evening, in autumn it is 01:00. Times past 24:00:00 belong to the previous service day, so to
 * know which trains run now we must also look at yesterday's trips.
 */
export const ZONE = 'Europe/Zurich';
const HOUR = 3_600_000;

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

/** Local Zurich wall-clock parts of an instant. */
export function zurichParts(utcMs: number): { y: number; m: number; d: number; h: number; min: number; s: number } {
  const p: Record<string, number> = {};
  for (const part of fmt.formatToParts(new Date(utcMs))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return { y: p.year!, m: p.month!, d: p.day!, h: p.hour!, min: p.minute!, s: p.second! };
}

/** Offset of Zurich time from UTC at an instant, in ms (+1 h in winter, +2 h in summer). */
export function zurichOffsetMs(utcMs: number): number {
  const p = zurichParts(utcMs);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Instant of a Zurich wall-clock time. We guess with the offset at the "same" UTC time and correct once,
 * which is exact except for wall times that do not exist (skipped hour in spring); those resolve forwards.
 */
export function zurichToUtc(y: number, m: number, d: number, h = 0, min = 0, s = 0): number {
  const local = Date.UTC(y, m - 1, d, h, min, s);
  const guess = local - zurichOffsetMs(local);
  return local - zurichOffsetMs(guess);
}

/** "20261216" → [2026, 12, 16] */
export function parseDate(yyyymmdd: string): [number, number, number] {
  if (!/^\d{8}$/.test(yyyymmdd)) throw new Error(`Bad date: ${yyyymmdd}`);
  return [+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6), +yyyymmdd.slice(6, 8)];
}

export function formatDate(y: number, m: number, d: number): string {
  return `${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`;
}

/** Calendar arithmetic on "YYYYMMDD" strings (no time zone involved). */
export function addDays(yyyymmdd: string, n: number): string {
  const [y, m, d] = parseDate(yyyymmdd);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return formatDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** The instant from which a service day's GTFS times are counted ("noon minus 12 h"). */
export function serviceDayStartUtc(yyyymmdd: string): number {
  const [y, m, d] = parseDate(yyyymmdd);
  return zurichToUtc(y, m, d, 12) - 12 * HOUR;
}

/** Zurich calendar date of an instant, "YYYYMMDD". */
export function zurichDate(utcMs: number): string {
  const p = zurichParts(utcMs);
  return formatDate(p.y, p.m, p.d);
}

/**
 * Service days whose trips may be running at this instant: today and yesterday (for times past 24:00).
 * Returns each with the instant in seconds relative to that day's start, which is what GTFS times use.
 */
export function activeServiceDays(utcMs: number): { date: string; secondsIntoDay: number }[] {
  const today = zurichDate(utcMs);
  return [addDays(today, -1), today].map((date) => ({ date, secondsIntoDay: (utcMs - serviceDayStartUtc(date)) / 1000 }));
}

/** Seconds → "HH:MM:SS" (may exceed 24 h, like GTFS). */
export function formatGtfsTime(sec: number): string {
  const s = Math.round(sec);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/**
 * Server clock with an offset: the browser measures (server time − local time) once per API response
 * and then uses local time + offset. That way a visitor's wrong clock does not move the trains.
 * Round-trip time is split in half (the classic NTP estimate).
 */
export function clockOffsetMs(serverTimeMs: number, requestSentMs: number, responseReceivedMs: number): number {
  return serverTimeMs - (requestSentMs + responseReceivedMs) / 2;
}
