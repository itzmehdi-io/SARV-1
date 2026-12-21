/**
 * Origin allow-list shared by the mutation guard, the pass-link builder and
 * the WebSocket authorize step.
 *
 * `request.host` (what the browser sent in `Host`) is attacker-controlled when
 * a request reaches the app directly, so it must never be the only thing an
 * Origin is compared against. Deployments should set `PUBLIC_ORIGIN` (comma
 * separated for several names, e.g. `https://rendan.pannexo.ir`); when it is
 * absent we fall back to the request's own origin, which is still the correct
 * answer for local development and for nginx behind a matching `server_name`.
 */

/** Returns the canonical `scheme://host` form, or null for garbage. */
export function normalizeOrigin(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** `PUBLIC_ORIGIN` / `APP_ORIGIN` entries, normalised. Empty when unset. */
export function configuredOrigins(): string[] {
  const raw = [process.env.PUBLIC_ORIGIN, process.env.APP_ORIGIN]
    .filter((entry): entry is string => Boolean(entry && entry.trim()))
    .join(",");
  const seen = new Set<string>();
  for (const part of raw.split(",")) {
    const origin = normalizeOrigin(part);
    if (origin) seen.add(origin);
  }
  return [...seen];
}

/**
 * Whether `origin` is allowed to address the app. When `PUBLIC_ORIGIN` is set
 * only listed origins pass; otherwise the origin must match `requestOrigin`
 * (the origin the request itself was addressed to).
 */
export function isAllowedOrigin(
  origin: string | null | undefined,
  requestOrigin: string | null,
): boolean {
  const candidate = normalizeOrigin(origin);
  if (!candidate) return false;
  const allowed = configuredOrigins();
  if (allowed.length > 0) return allowed.includes(candidate);
  const expected = normalizeOrigin(requestOrigin);
  return Boolean(expected && candidate === expected);
}

/** The origin requests should be addressed to, for absolute links. */
export function publicOrigin(request: Request): string {
  const configured = configuredOrigins();
  if (configured.length > 0) return configured[0];
  // `request.url` already reflects the proxy's Host and X-Forwarded-Proto.
  return new URL(request.url).origin;
}
