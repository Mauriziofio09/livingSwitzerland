/**
 * Polite fetch for external services:
 * - always sends our User-Agent,
 * - on HTTP 429 (too many requests) waits and retries with exponential backoff,
 * - on HTTP 403 (forbidden) stops at once, because retrying would be abuse.
 */
export class ForbiddenError extends Error {}

export interface PoliteFetchOptions {
  userAgent: string;
  headers?: Record<string, string>;
  maxRetries?: number;
  baseDelayMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/** Delay before retry number `attempt` (0-based): base, 2*base, 4*base ... capped at 60 s. */
export function backoffDelay(attempt: number, baseMs: number, retryAfterHeader?: string | null): number {
  const retryAfter = Number(retryAfterHeader);
  if (retryAfterHeader && Number.isFinite(retryAfter) && retryAfter > 0) return retryAfter * 1000;
  return Math.min(60_000, baseMs * 2 ** attempt);
}

export async function politeFetch(url: string, opts: PoliteFetchOptions): Promise<Response> {
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const maxRetries = opts.maxRetries ?? 5;
  for (let attempt = 0; ; attempt++) {
    const res = await doFetch(url, { headers: { 'User-Agent': opts.userAgent, ...opts.headers }, redirect: 'follow' });
    if (res.status === 403) throw new ForbiddenError(`403 Forbidden for ${url}: stopping.`);
    if (res.status !== 429 || attempt >= maxRetries) return res;
    await sleep(backoffDelay(attempt, opts.baseDelayMs ?? 2000, res.headers.get('retry-after')));
  }
}
