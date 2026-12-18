/**
 * Client-IP resolution for the nginx-only deployment.
 *
 * Trust boundary: Node listens on loopback and nginx is the only public
 * entry point. nginx REPLACES X-Forwarded-For with `$remote_addr` (see
 * deploy/nginx-rendan.conf), and `server.mjs` normalises the header again
 * before the app sees it: forwarding headers from a non-loopback peer are
 * discarded, and CF-Connecting-IP / Forwarded are always stripped. There is
 * no Cloudflare in front of this app, so CF-Connecting-IP is never trusted —
 * a client can send it freely and it must not influence rate limits or the
 * audit log.
 *
 * If a chain still arrives (nginx configured to append instead of replace),
 * the LAST entry is the address nginx itself observed; earlier entries are
 * client-supplied and spoofable, so they are ignored.
 */

function bareAddress(value: string): string {
  const trimmed = value.trim();
  const unbracketed =
    trimmed.startsWith("[") && trimmed.endsWith("]")
      ? trimmed.slice(1, -1)
      : trimmed;
  return unbracketed.startsWith("::ffff:")
    ? unbracketed.slice(7)
    : unbracketed;
}

function isIpv4(value: string): boolean {
  const parts = value.split(".");
  return (
    parts.length === 4 &&
    parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
  );
}

function isIpv6(value: string): boolean {
  if (!value.includes(":") || value.includes("%")) return false;
  // Accept the forms nginx $remote_addr produces; reject anything exotic.
  return /^[0-9a-fA-F:]+$/.test(value) && value.split(":").length <= 9;
}

export function isValidIp(value: string): boolean {
  const ip = bareAddress(value);
  return isIpv4(ip) || isIpv6(ip);
}

/** Last valid hop of an X-Forwarded-For value, or null. */
export function forwardedForIp(value: string | null): string | null {
  if (!value) return null;
  const entries = value.split(",").map((entry) => bareAddress(entry));
  const last = entries[entries.length - 1];
  return last && isValidIp(last) ? last : null;
}

export function clientIpFromHeaders(headers: Headers): string {
  return forwardedForIp(headers.get("X-Forwarded-For")) ?? "local";
}
