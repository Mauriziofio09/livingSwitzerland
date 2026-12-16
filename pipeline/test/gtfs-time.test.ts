import { describe, expect, it } from 'vitest';
import { activeServices, parseGtfsTime, weekdayIndex } from '../src/lib/gtfs-time.ts';

describe('GTFS time helpers', () => {
  it('parses times past midnight', () => {
    expect(parseGtfsTime('00:00:00')).toBe(0);
    expect(parseGtfsTime('25:13:30')).toBe(25 * 3600 + 13 * 60 + 30);
    expect(() => parseGtfsTime('xx')).toThrow();
  });
  it('knows weekdays', () => {
    expect(weekdayIndex('20261216')).toBe(2); // Wednesday
    expect(weekdayIndex('20261220')).toBe(6); // Sunday
  });
  it('applies calendar_dates on top of calendar', () => {
    const cal = [{ service_id: 'A', monday: '0', tuesday: '0', wednesday: '1', thursday: '0', friday: '0', saturday: '0', sunday: '0', start_date: '20261213', end_date: '20271211' }];
    const dates = [{ service_id: 'A', date: '20261216', exception_type: '2' }, { service_id: 'B', date: '20261216', exception_type: '1' }];
    const r = activeServices(cal, dates, ['20261216', '20261223']);
    expect([...r.get('20261216')!]).toEqual(['B']);
    expect([...r.get('20261223')!]).toEqual(['A']);
  });
});
