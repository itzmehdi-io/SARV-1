import { describe, expect, it } from "vitest";
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  randomToken,
  sha256Hex,
  verifyPassword,
} from "./password";

/** Builds a stored hash with an arbitrary (cheap) iteration count. */
async function legacyHash(password: string, iterations: number) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
  return `pbkdf2$${iterations}$${b64(salt)}$${b64(new Uint8Array(bits))}`;
}

describe("hashPassword / verifyPassword", () => {
  it("round-trips, rejects a wrong password and salts every hash", async () => {
    const first = await hashPassword("correct horse");
    const second = await hashPassword("correct horse");

    expect(first).toMatch(/^pbkdf2\$600000\$[^$]+\$[^$]+$/);
    expect(first).not.toBe(second);
    expect(await verifyPassword("correct horse", first)).toBe(true);
    expect(await verifyPassword("correct horsf", first)).toBe(false);
    expect(await verifyPassword("", first)).toBe(false);
  });

  it("still verifies older hashes made with a lower iteration count", async () => {
    const stored = await legacyHash("old-password", 100_000);
    expect(await verifyPassword("old-password", stored)).toBe(true);
    expect(await verifyPassword("other", stored)).toBe(false);
  });

  it("rejects malformed stored values instead of throwing", async () => {
    for (const stored of [
      "",
      "plain-text",
      "pbkdf2$600000$onlythree",
      "bcrypt$10$AAAA$BBBB",
      "pbkdf2$abc$AAAA$BBBB",
      "pbkdf2$0$AAAA$BBBB",
      "pbkdf2$600000$***$***",
    ]) {
      expect(await verifyPassword("x", stored)).toBe(false);
    }
  });

  it("refuses an iteration count above the verify ceiling (DoS guard)", async () => {
    const stored = "pbkdf2$2000001$AAAAAAAAAAAAAAAAAAAAAA==$AAAA";
    expect(await verifyPassword("x", stored)).toBe(false);
  });

  it("ships a well-formed dummy hash that no ordinary password matches", async () => {
    expect(DUMMY_PASSWORD_HASH.split("$")).toHaveLength(4);
    expect(await verifyPassword("password", DUMMY_PASSWORD_HASH)).toBe(false);
  });
});

describe("sha256Hex", () => {
  it("matches the published SHA-256 test vector", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("randomToken", () => {
  it("is URL-safe, unpadded and unique", () => {
    const a = randomToken();
    const b = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(42);
    expect(randomToken(8)).toMatch(/^[A-Za-z0-9_-]{10,11}$/);
  });
});
