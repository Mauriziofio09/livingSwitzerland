import { describe, expect, it } from 'vitest';
import { DEFAULT_USER_AGENT, gtfsPermalink, loadConfig } from '../src/config.ts';

describe('loadConfig', () => {
  it('uses defaults', () => {
    expect(loadConfig({})).toEqual({ timetableYear: 2027, userAgent: DEFAULT_USER_AGENT });
  });
  it('reads the year and rejects nonsense', () => {
    expect(loadConfig({ TIMETABLE_YEAR: '2028' }).timetableYear).toBe(2028);
    expect(() => loadConfig({ TIMETABLE_YEAR: 'abc' })).toThrow();
  });
  it('builds the permalink from the year', () => {
    expect(gtfsPermalink(2028)).toContain('timetable-2028-gtfs2020');
  });
});
