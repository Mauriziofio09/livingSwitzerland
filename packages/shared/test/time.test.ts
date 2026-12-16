import { describe, expect, it } from 'vitest';
import {
  activeServiceDays, addDays, clockOffsetMs, formatGtfsTime, serviceDayStartUtc, zurichDate, zurichOffsetMs, zurichToUtc,
} from '../src/time.ts';

const iso = (ms: number) => new Date(ms).toISOString();

describe('Zurich time zone', () => {
  it('knows winter and summer offsets', () => {
    expect(zurichOffsetMs(Date.UTC(2026, 11, 16, 12))).toBe(3_600_000);
    expect(zurichOffsetMs(Date.UTC(2027, 6, 1, 12))).toBe(7_200_000);
  });
  it('converts wall-clock time to UTC', () => {
    expect(iso(zurichToUtc(2026, 12, 16, 8, 30))).toBe('2026-12-16T07:30:00.000Z');
    expect(iso(zurichToUtc(2027, 7, 1, 8, 30))).toBe('2027-07-01T06:30:00.000Z');
  });
  it('handles the DST switch hours', () => {
    // Spring: 02:00 → 03:00 on 28 March 2027. 01:59 CET is 00:59 UTC, 03:00 CEST is 01:00 UTC.
    expect(iso(zurichToUtc(2027, 3, 28, 1, 59))).toBe('2027-03-28T00:59:00.000Z');
    expect(iso(zurichToUtc(2027, 3, 28, 3, 0))).toBe('2027-03-28T01:00:00.000Z');
    // Autumn: 03:00 → 02:00 on 31 October 2027. 04:00 CET is 03:00 UTC.
    expect(iso(zurichToUtc(2027, 10, 31, 4, 0))).toBe('2027-10-31T03:00:00.000Z');
  });
});

describe('service days', () => {
  it('starts at local midnight on normal days', () => {
    expect(iso(serviceDayStartUtc('20261216'))).toBe('2026-12-15T23:00:00.000Z');
    expect(iso(serviceDayStartUtc('20270701'))).toBe('2027-06-30T22:00:00.000Z');
  });
  it('uses "noon minus 12 h" on DST days (GTFS rule)', () => {
    // Spring: noon CEST = 10:00 UTC, minus 12 h = 22:00 UTC the day before = 23:00 CET local.
    expect(iso(serviceDayStartUtc('20270328'))).toBe('2027-03-27T22:00:00.000Z');
    // Autumn: noon CET = 11:00 UTC, minus 12 h = 23:00 UTC = 01:00 CEST local.
    expect(iso(serviceDayStartUtc('20271031'))).toBe('2027-10-30T23:00:00.000Z');
  });
  it('a GTFS time of 08:00 on the spring DST day is 08:00 local', () => {
    expect(iso(serviceDayStartUtc('20270328') + 8 * 3600_000)).toBe(iso(zurichToUtc(2027, 3, 28, 8)));
  });
  it('a time past midnight belongs to the previous service day', () => {
    // 00:30 local on 17 Dec is 24:30:00 of service day 16 Dec.
    const t = zurichToUtc(2026, 12, 17, 0, 30);
    const days = activeServiceDays(t);
    expect(days.map((d) => d.date)).toEqual(['20261216', '20261217']);
    expect(days[0]!.secondsIntoDay).toBe(24.5 * 3600);
    expect(days[1]!.secondsIntoDay).toBe(0.5 * 3600);
  });
  it('does date arithmetic across months and years', () => {
    expect(addDays('20261231', 1)).toBe('20270101');
    expect(addDays('20270301', -1)).toBe('20270228');
    expect(zurichDate(Date.UTC(2026, 11, 31, 23, 30))).toBe('20270101');
  });
  it('formats times past 24 h', () => expect(formatGtfsTime(25 * 3600 + 61)).toBe('25:01:01'));
});

it('estimates the server clock offset from the round trip', () => {
  // Sent at 1000, received at 1200 (local); server said 5100 → it was 5100 at local 1100.
  expect(clockOffsetMs(5100, 1000, 1200)).toBe(4000);
});
