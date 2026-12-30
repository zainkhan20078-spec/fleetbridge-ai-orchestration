/**
 * Failed-login limiter. State lives in this process only: it resets on restart
 * and each replica counts separately. The client key comes from a header that a
 * direct caller can forge, so the global cap is what bounds guessing. The cost
 * is that someone flooding bad passwords can lock the login for one window.
 */
export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILURES_PER_CLIENT = 5;
export const MAX_FAILURES_TOTAL = 50;

type Bucket = { count: number; resetAt: number };

const clients = new Map<string, Bucket>();
let total: Bucket = { count: 0, resetAt: 0 };

const live = (bucket: Bucket | undefined, now: number): Bucket =>
  bucket && bucket.resetAt > now ? bucket : { count: 0, resetAt: now + WINDOW_MS };

/** Seconds to wait before another attempt, or 0 if one is allowed. */
export function retryAfterSeconds(client: string, now = Date.now()): number {
  const own = live(clients.get(client), now);
  const all = live(total, now);
  const resetAt = Math.max(
    own.count >= MAX_FAILURES_PER_CLIENT ? own.resetAt : 0,
    all.count >= MAX_FAILURES_TOTAL ? all.resetAt : 0,
  );
  return resetAt ? Math.ceil((resetAt - now) / 1000) : 0;
}

export function recordFailure(client: string, now = Date.now()): void {
  if (total.resetAt <= now) clients.clear();
  total = live(total, now);
  total.count += 1;
  const own = live(clients.get(client), now);
  own.count += 1;
  clients.set(client, own);
}

export const clearFailures = (client: string): void => {
  clients.delete(client);
};

export function resetThrottle(): void {
  clients.clear();
  total = { count: 0, resetAt: 0 };
}
