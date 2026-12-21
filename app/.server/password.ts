// New hashes use the OWASP-recommended PBKDF2-HMAC-SHA256 count. The old
// 100,000 was the Cloudflare Workers Web Crypto ceiling; `verifyPassword`
// reads the count out of the stored value, so existing hashes keep working
// and are upgraded naturally whenever a password is set again.
const ITERATIONS = 600_000;
const MAX_VERIFY_ITERATIONS = 2_000_000;
const KEY_LENGTH_BITS = 256;

/**
 * Pre-computed hash of an arbitrary throwaway password. Login verifies against
 * it when the account does not exist so both paths take the same time and
 * account existence cannot be inferred from the response time.
 */
export const DUMMY_PASSWORD_HASH =
  "pbkdf2$600000$u6XniiQ3zkygz256qjjZ9g==$jc8SS8F+qUy6KqPcvz9I2VtBK5KETLP6SE3Bl6gFRSU=";

type Bytes = Uint8Array<ArrayBuffer>;

function bytesToBase64(bytes: Bytes): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Bytes {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function derive(
  password: string,
  salt: Bytes,
  iterations: number,
): Promise<Bytes> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations,
    },
    key,
    KEY_LENGTH_BITS,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, ITERATIONS);
  return `pbkdf2$${ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(hash)}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  if (
    !Number.isFinite(iterations) ||
    iterations < 1 ||
    iterations > MAX_VERIFY_ITERATIONS
  ) {
    return false;
  }
  let salt: Bytes;
  let expected: Bytes;
  try {
    salt = base64ToBytes(parts[2]);
    expected = base64ToBytes(parts[3]);
  } catch {
    return false;
  }
  const actual = await derive(password, salt, iterations);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

/**
 * Whether a stored hash was produced with weaker parameters than the current
 * policy (for example the old 100k-iteration Worker hashes). Login uses this
 * to upgrade the row after a successful verification, so no one has to reset
 * their password for the stronger count to take effect.
 */
export function needsRehash(stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return true;
  const iterations = Number(parts[1]);
  return !Number.isFinite(iterations) || iterations < ITERATIONS;
}

export async function sha256Hex(value: string): Promise<string> {  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function randomToken(bytes = 32): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
