import { describe, expect, it } from 'vitest';
import { backoffDelay, ForbiddenError, politeFetch } from '../src/lib/http.ts';

const res = (status: number) => new Response('', { status });

describe('politeFetch', () => {
  it('retries 429 with growing delays, then succeeds', async () => {
    const statuses = [429, 429, 200];
    const waits: number[] = [];
    const r = await politeFetch('x', {
      userAgent: 'test', baseDelayMs: 100,
      fetchImpl: async () => res(statuses.shift()!),
      sleep: async (ms) => { waits.push(ms); },
    });
    expect(r.status).toBe(200);
    expect(waits).toEqual([100, 200]);
  });
  it('stops on 403', async () => {
    await expect(politeFetch('x', { userAgent: 't', fetchImpl: async () => res(403) })).rejects.toBeInstanceOf(ForbiddenError);
  });
  it('honours Retry-After and caps the delay', () => {
    expect(backoffDelay(0, 100, '7')).toBe(7000);
    expect(backoffDelay(20, 100)).toBe(60_000);
  });
});
