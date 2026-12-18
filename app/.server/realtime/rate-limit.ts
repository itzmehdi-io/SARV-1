/**
 * Fixed-window rate limiter for the security-sensitive endpoints (login,
 * registration, attendance punches, public boards).
 *
 * On Workers this lived in a Durable Object so every isolate shared one
 * counter; a single Node process owns the whole map, which is the same
 * guarantee without the object. The contract callers depend on is unchanged:
 * `consume()` never throws, and when it cannot account for a request it
 * fails **closed** — a broken limiter must not become an open door.
 */

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
};

type Bucket = {
  count: number;
  resetAt: number;
};

const buckets = new Map<string, Bucket>();

/** Sweep once the map gets large enough that stale keys could pile up. */
const SWEEP_AT = 2_000;

const MAX_BUCKETS = 10_000;

function sweep(now: number): void {
  if (buckets.size < SWEEP_AT) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  // Hard cap: unique usernames/IPs must not grow the map without bound
  // inside a window. Evict oldest-inserted buckets first.
  while (buckets.size > MAX_BUCKETS) {
    const oldest = buckets.keys().next().value;
    if (oldest === undefined) break;
    buckets.delete(oldest);
  }
}

export async function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  try {
    const now = Date.now();
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      sweep(now);
      return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterMs: 0 };
    }

    if (bucket.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(0, bucket.resetAt - now),
      };
    }

    bucket.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, limit - bucket.count),
      retryAfterMs: 0,
    };
  } catch (error) {
    // Fail closed: every caller protects a security-sensitive action (login,
    // registration, attendance). A storage hiccup must not disable throttling.
    console.error("rate limit failed", error);
    return { allowed: false, remaining: 0, retryAfterMs: 30_000 };
  }
}

export async function resetRateLimit(key: string): Promise<void> {
  try {
    buckets.delete(key);
  } catch (error) {
    console.error("rate limit reset failed", error);
  }
}

/** Test hook: drops every bucket so cases start from a clean window. */
export function resetAllRateLimits(): void {
  buckets.clear();
}
