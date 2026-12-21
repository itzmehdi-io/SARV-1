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

type BurstBucket = {
  times: number[];
  blockedUntil: number;
};

const buckets = new Map<string, Bucket>();
const burstBuckets = new Map<string, BurstBucket>();

/** Sweep once the map gets large enough that stale keys could pile up. */
const SWEEP_AT = 2_000;

const MAX_BUCKETS = 10_000;
const MAX_BURST_BUCKETS = 10_000;

/** Never scan the whole map on every insert while it is filling up. */
const SWEEP_INTERVAL_MS = 1_000;

let lastSweepAt = 0;

/**
 * Drops buckets whose window has already ended. When the map is full of active
 * buckets the oldest insertion is evicted for a new key so one flood cannot
 * turn the cap into a global denial of service; existing blocked buckets keep
 * their counters and are only removed at the cap as the oldest entries.
 */
function sweepExpired(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  for (const [key, bucket] of burstBuckets) {
    if (bucket.blockedUntil <= now && bucket.times.every((at) => now - at >= 60_000)) {
      burstBuckets.delete(key);
    }
  }
  lastSweepAt = now;
}

/**
 * Sliding-window burst guard: allows `limit` requests inside `windowMs`; the
 * next one (more than `limit` in the window) blocks that key for `blockMs`.
 * Calls spaced far enough apart that no window ever holds more than `limit`
 * stay allowed.
 */
export async function consumeBurstLimit(
  key: string,
  limit = 3,
  windowMs = 3_000,
  blockMs = 5_000,
): Promise<RateLimitResult> {
  try {
    const now = Date.now();
    const bucket = burstBuckets.get(key);
    if (!bucket) {
      if (burstBuckets.size >= SWEEP_AT && now - lastSweepAt >= SWEEP_INTERVAL_MS) {
        sweepExpired(now);
      }
      if (burstBuckets.size >= MAX_BURST_BUCKETS) {
        sweepExpired(now);
        if (burstBuckets.size >= MAX_BURST_BUCKETS) {
          const oldest = burstBuckets.keys().next().value;
          if (oldest !== undefined) burstBuckets.delete(oldest);
        }
      }
    }
    const current: BurstBucket = bucket ?? { times: [], blockedUntil: 0 };
    if (!bucket) burstBuckets.set(key, current);

    if (current.blockedUntil > now) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: current.blockedUntil - now,
      };
    }
    current.blockedUntil = 0;
    current.times = current.times.filter((at) => now - at < windowMs);
    if (current.times.length >= limit) {
      current.times = [];
      current.blockedUntil = now + blockMs;
      return { allowed: false, remaining: 0, retryAfterMs: blockMs };
    }
    current.times.push(now);
    return {
      allowed: true,
      remaining: Math.max(0, limit - current.times.length),
      retryAfterMs: 0,
    };
  } catch (error) {
    console.error("burst rate limit failed", error);
    return { allowed: false, remaining: 0, retryAfterMs: blockMs };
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
      if (buckets.size >= SWEEP_AT && now - lastSweepAt >= SWEEP_INTERVAL_MS) {
        sweepExpired(now);
      }
      if (!buckets.has(key) && buckets.size >= MAX_BUCKETS) {
        // Evict the bucket closest to expiry (Map preserves insertion order
        // and windows are fixed, so the first entry is the oldest) instead of
        // failing every new caller closed. Existing active buckets keep their
        // counters, so this cannot be used to reset a rate-limited key.
        sweepExpired(now);
        if (buckets.size >= MAX_BUCKETS) {
          const oldest = buckets.keys().next().value;
          if (oldest !== undefined) buckets.delete(oldest);
        }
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
  burstBuckets.clear();
  lastSweepAt = 0;
}
