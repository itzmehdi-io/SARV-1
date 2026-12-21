import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
  secretsEqual,
} from "./password-vault";

describe("password vault", () => {
  it("round-trips a secret and never embeds the plaintext", () => {
    const ciphertext = encryptSecret("my-secret-pass");
    expect(ciphertext).toMatch(/^v1\./);
    expect(ciphertext).not.toContain("my-secret-pass");
    expect(isEncryptedSecret(ciphertext)).toBe(true);
    expect(decryptSecret(ciphertext)).toBe("my-secret-pass");
    expect(secretsEqual(decryptSecret(ciphertext) ?? "", "my-secret-pass")).toBe(
      true,
    );
  });

  it("uses a fresh IV for every encryption", () => {
    const a = encryptSecret("same");
    const b = encryptSecret("same");
    expect(a).not.toBe(b);
    expect(decryptSecret(a)).toBe("same");
    expect(decryptSecret(b)).toBe("same");
  });

  it("returns null for malformed or tampered values instead of throwing", () => {
    expect(decryptSecret(null)).toBeNull();
    expect(decryptSecret("plaintext")).toBeNull();
    expect(decryptSecret("v1.abc.def.ghi")).toBeNull();
    const cipher = encryptSecret("hello");
    const tampered = `${cipher.slice(0, -2)}xx`;
    expect(decryptSecret(tampered)).toBeNull();
  });
});
