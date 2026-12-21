import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * Reversible-at-rest storage for member passwords.
 *
 * The admin panel has to be able to show a member their current password, so a
 * one-way hash is not enough. Storing the plaintext (the old
 * `password_plain` column) meant every database backup, every `SELECT *` and
 * every careless log line leaked live credentials. Instead the password is
 * encrypted with AES-256-GCM under a key that never lives in the database.
 *
 * The key comes from `PASSWORD_ENCRYPTION_KEY` when it is set (base64 or hex,
 * 32 bytes). Otherwise a key is generated once and kept in a `0600` file next
 * to the database (`PASSWORD_KEY_FILE` overrides the location). Losing that
 * file only means the stored copies cannot be read — logins keep working
 * because they use the PBKDF2 hash; an admin can simply reset the password.
 *
 * Ciphertext format: `v1.<iv>.<ciphertext>.<tag>` (all base64url).
 */

const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";
const IV_BYTES = 12;
const KEY_BYTES = 32;

let cachedKey: Buffer | null = null;

function decodeEnvKey(raw: string): Buffer | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^[0-9a-f]{64}$/i.test(value)) return Buffer.from(value, "hex");
  try {
    const decoded = Buffer.from(value, "base64");
    return decoded.length === KEY_BYTES ? decoded : null;
  } catch {
    return null;
  }
}

function keyFilePath(): string | null {
  const override = process.env.PASSWORD_KEY_FILE;
  if (override) return resolve(process.cwd(), override);
  const configured = process.env.DATABASE_PATH ?? "data/camp-attendance.db";
  // An in-memory database has no directory to persist a key in; the process
  // generates a throwaway key below, which is all the tests need.
  if (configured === ":memory:") return null;
  return resolve(dirname(resolve(process.cwd(), configured)), ".password-key");
}

function loadKey(): Buffer {
  if (cachedKey) return cachedKey;

  const fromEnv = decodeEnvKey(process.env.PASSWORD_ENCRYPTION_KEY ?? "");
  if (fromEnv) {
    cachedKey = fromEnv;
    return cachedKey;
  }
  if (process.env.PASSWORD_ENCRYPTION_KEY?.trim()) {
    throw new Error(
      "PASSWORD_ENCRYPTION_KEY must be 32 bytes, encoded as base64 or 64 hex characters.",
    );
  }

  const file = keyFilePath();
  if (!file) {
    cachedKey = randomBytes(KEY_BYTES);
    return cachedKey;
  }

  if (existsSync(file)) {
    const stored = readFileSync(file, "utf8").trim();
    const decoded = decodeEnvKey(stored);
    if (!decoded) {
      throw new Error(
        `Password key file ${file} is corrupt; expected 32 bytes as base64 or hex.`,
      );
    }
    cachedKey = decoded;
    return cachedKey;
  }

  const generated = randomBytes(KEY_BYTES);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, generated.toString("base64"), { mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    // Windows ignores POSIX modes; the file is still created owner-only where
    // the platform supports it.
  }
  cachedKey = generated;
  return cachedKey;
}

/** True when `value` is a value this module produced (and can decrypt). */
export function isEncryptedSecret(value: string | null | undefined): boolean {
  return Boolean(value && value.startsWith(`${VERSION}.`));
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, loadKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    VERSION,
    iv.toString("base64url"),
    encrypted.toString("base64url"),
    tag.toString("base64url"),
  ].join(".");
}

/**
 * Returns the plaintext, or `null` when the value is missing, malformed or was
 * encrypted under a different key. Never throws: a corrupt row must not take
 * the member page (or the whole login flow) down.
 */
export function decryptSecret(value: string | null | undefined): string | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) return null;
  try {
    const iv = Buffer.from(parts[1], "base64url");
    const encrypted = Buffer.from(parts[2], "base64url");
    const tag = Buffer.from(parts[3], "base64url");
    if (iv.length !== IV_BYTES || tag.length !== 16) return null;
    const decipher = createDecipheriv(ALGORITHM, loadKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

/** Constant-time comparison for two recovered secrets (used by tests). */
export function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Test hook: forget the cached key so a fresh process/key can be simulated. */
export function resetPasswordKeyForTests(): void {
  cachedKey = null;
}
