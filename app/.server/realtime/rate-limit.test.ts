import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  consumeBurstLimit,
  consumeRateLimit,
  refundRateLimit,
  resetAllRateLimits,
  resetRateLimit,
} from "./rate-limit";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-08T10:00:00.000Z"));
  resetAllRateLimits();
});

afterEach(() => {
  vi.useRealTimers();
  resetAllRateLimits();
});

describe("consumeBurstLimit", () => {
  it("allows 3 triggers in 3 seconds, then blocks the 4th for 5 seconds", async () => {
    const key = "admin-action:admin-1";
    for (let i = 0; i < 3; i += 1) {
      const result = await consumeBurstLimit(key);
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(2 - i);
    }

    const blocked = await consumeBurstLimit(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(5_000);

    vi.advanceTimersByTime(4_999);
    const stillBlocked = await consumeBurstLimit(key);
    expect(stillBlocked.allowed).toBe(false);
    expect(stillBlocked.retryAfterMs).toBe(1);

    vi.advanceTimersByTime(1);
    expect((await consumeBurstLimit(key)).allowed).toBe(true);
  });

  it("keeps showing feedback for clicks spaced 1 second or more apart", async () => {
    const key = "admin-action:steady";
    for (let i = 0; i < 8; i += 1) {
      expect((await consumeBurstLimit(key)).allowed).toBe(true);
      vi.advanceTimersByTime(1_000);
    }
  });

  it("tracks burst limits per key and clears them on reset", async () => {
    for (let i = 0; i < 4; i += 1) await consumeBurstLimit("burst:a");
    expect((await consumeBurstLimit("burst:a")).allowed).toBe(false);
    expect((await consumeBurstLimit("burst:b")).allowed).toBe(true);

    resetAllRateLimits();
    expect((await consumeBurstLimit("burst:a")).allowed).toBe(true);
  });
});

describe("consumeRateLimit", () => {
  it("allows requests up to the limit, then blocks with a retry hint", async () => {
    const key = "login:user:demo";
    const limit = 3;

    for (let i = 0; i < limit; i += 1) {
      const result = await consumeRateLimit(key, limit, 60_000);
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(limit - 1 - i);
      expect(result.retryAfterMs).toBe(0);
    }

    const blocked = await consumeRateLimit(key, limit, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(blocked.retryAfterMs).toBeLessThanOrEqual(60_000);
  });

  it("keeps counters per key, so one caller cannot exhaust another's budget", async () => {
    await consumeRateLimit("login:user:a", 1, 60_000);
    expect((await consumeRateLimit("login:user:a", 1, 60_000)).allowed).toBe(
      false,
    );
    expect((await consumeRateLimit("login:user:b", 1, 60_000)).allowed).toBe(
      true,
    );
  });

  it("opens a fresh window once the old one expires", async () => {
    const key = "punch:student:1:1.2.3.4";
    expect((await consumeRateLimit(key, 1, 1_000)).allowed).toBe(true);
    expect((await consumeRateLimit(key, 1, 1_000)).allowed).toBe(false);

    vi.advanceTimersByTime(1_001);

    expect((await consumeRateLimit(key, 1, 1_000)).allowed).toBe(true);
  });

  it("reset() clears only the key it is given", async () => {
    await consumeRateLimit("a", 1, 60_000);
    await consumeRateLimit("b", 1, 60_000);

    await resetRateLimit("a");

    expect((await consumeRateLimit("a", 1, 60_000)).allowed).toBe(true);
    expect((await consumeRateLimit("b", 1, 60_000)).allowed).toBe(false);
  });

  it("evicts only the oldest window at the bucket cap so new callers are not denied", async () => {
    const firstKey = "active:first";
    expect((await consumeRateLimit(firstKey, 1, 60_000)).allowed).toBe(true);
    expect((await consumeRateLimit(firstKey, 1, 60_000)).allowed).toBe(false);

    for (let i = 0; i < 9_999; i += 1) {
      expect((await consumeRateLimit(`active:${i + 1}`, 1, 60_000)).allowed).toBe(
        true,
      );
    }

    const overflow = await consumeRateLimit("overflow:key", 1, 60_000);
    expect(overflow.allowed).toBe(true);
    // Only the oldest bucket made room; recent active counters stay intact.
    expect((await consumeRateLimit("active:2", 1, 60_000)).allowed).toBe(false);
    expect((await consumeRateLimit("overflow:key", 1, 60_000)).allowed).toBe(
      false,
    );

    // Once windows expire, the next insert sweeps them and succeeds again.
    vi.advanceTimersByTime(60_001);
    expect((await consumeRateLimit("after:sweep", 1, 60_000)).allowed).toBe(
      true,
    );
  });
  it("refund returns only one unit and keeps other failures in the bucket", async () => {
    const key = "register:ip:203.0.113.7";
    // Four failed registrations from this IP, then one success.
    for (let i = 0; i < 4; i += 1) {
      expect((await consumeRateLimit(key, 5, 600_000)).allowed).toBe(true);
    }
    expect((await consumeRateLimit(key, 5, 600_000)).allowed).toBe(true);
    await refundRateLimit(key);
    // Exactly one more attempt fits; the four failures still count, so the
    // fail/succeed cycle cannot reset the cap.
    expect((await consumeRateLimit(key, 5, 600_000)).allowed).toBe(true);
    expect((await consumeRateLimit(key, 5, 600_000)).allowed).toBe(false);
  });
});
