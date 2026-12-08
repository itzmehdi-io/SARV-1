import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  consumeRateLimit,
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

});
