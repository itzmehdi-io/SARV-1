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

/** Never scan the whole map on every insert while it is filling up. */
const SWEEP_INTERVAL_MS = 1_000;

let lastSweepAt = 0;

/**
 * Drops only buckets whose window has already ended. Active buckets are never
 * evicted: evicting them would reset a caller's counter early and turn the
 * hard cap into a rate-limit bypass. When the cap is reached with every
 * bucket still active, callers fail closed instead.
 */
function sweepExpired(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  lastSweepAt = now;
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
      if (buckets.size >= SWEEP_AT && now - lastSweepAt >= SWEEP_INTERVAL_MS) {
        sweepExpired(now);
      }
      if (!buckets.has(key) && buckets.size >= MAX_BUCKETS) {
        return { allowed: false, remaining: 0, retryAfterMs: 30_000 };
      }
      buckets.set(key, { count: 1, resetAt: now + windowMs });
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

/**
 * Returns ONE consumed unit to a bucket — e.g. a successful registration
 * should not count toward the failed-attempt cap, but it must not erase
 * other callers' failures sharing the same IP bucket either.
 */
export async function refundRateLimit(key: string): Promise<void> {
  try {
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= Date.now()) return;
    bucket.count = Math.max(0, bucket.count - 1);
    if (bucket.count === 0) buckets.delete(key);
  } catch (error) {
    console.error("rate limit refund failed", error);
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
  lastSweepAt = 0;
}
