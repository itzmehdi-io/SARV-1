import { env } from "~/.server/env";
import { SESSION_COOKIE } from "~/shared/constants";
import { parseAdminRolesColumn } from "~/shared/admin-roles";
import type { SessionUser } from "~/shared/types";
import { getSettings } from "./services/settings";
import { randomToken, sha256Hex } from "./password";
import { clientIpFromHeaders } from "./client-ip";

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    const key = trimmed.slice(0, index);
    if (key !== name) continue;
    const value = trimmed.slice(index + 1);
    try {
      return decodeURIComponent(value);
    } catch {
      // A malformed percent-escape must not crash the request; treat the
      // cookie as missing so the visitor simply gets a fresh login.
      return null;
    }
  }
  return null;
}

export function serializeSessionCookie(
  token: string | null,
  maxAgeSeconds: number | null,
  secure: boolean,
): string {
  const parts = [
    `${SESSION_COOKIE}=${token ?? ""}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (!token) {
    parts.push("Max-Age=0");
  } else if (maxAgeSeconds !== null) {
    parts.push(`Max-Age=${maxAgeSeconds}`);
  }
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function isSecureRequest(request: Request): boolean {
  return new URL(request.url).protocol === "https:";
}

export function clientIp(request: Request): string {
  // `server.mjs` is the trust boundary and hands the app a single
  // normalised X-Forwarded-For from nginx (which resolves the real visitor
  // itself, including behind the optional Cloudflare CDN). CF-Connecting-IP
  // is never trusted by the app; clients can spoof it freely.
  return clientIpFromHeaders(request.headers);
}

export async function createSession(
  role: "student" | "admin",
  subjectId: string,
  request: Request,
  remember = true,
): Promise<{ token: string; maxAge: number; cookie: string }> {
  const settings = await getSettings();
  const maxAge =
    role === "admin"
      ? settings.adminSessionHours * 3600
      : settings.studentSessionDays * 86400;
  const token = randomToken(32);
  const id = await sha256Hex(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + maxAge * 1000).toISOString();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO sessions (id, role, subject_id, created_at, expires_at, last_seen_at, ip, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      role,
      subjectId,
      now.toISOString(),
      expiresAt,
      now.toISOString(),
      clientIp(request),
      (request.headers.get("User-Agent") ?? "").slice(0, 300),
    ),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(
      now.toISOString(),
    ),
  ]);

  return {
    token,
    maxAge,
    // Unchecked "remember me" keeps the browser-session cookie (no Max-Age)
    // while the server-side session still expires at the configured limit.
    cookie: serializeSessionCookie(
      token,
      remember ? maxAge : null,
      isSecureRequest(request),
    ),
  };
}

export async function destroySession(
  request: Request,
  sessionId?: string,
): Promise<string> {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) {
    const id = sessionId ?? (await sha256Hex(token));
    await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
  }
  return serializeSessionCookie(null, 0, isSecureRequest(request));
}

export async function revokeSessionsFor(
  role: "student" | "admin",
  subjectId: string,
  exceptSessionId?: string,
): Promise<void> {
  if (exceptSessionId) {
    await env.DB.prepare(
      "DELETE FROM sessions WHERE role = ? AND subject_id = ? AND id <> ?",
    )
      .bind(role, subjectId, exceptSessionId)
      .run();
  } else {
    await env.DB.prepare(
      "DELETE FROM sessions WHERE role = ? AND subject_id = ?",
    )
      .bind(role, subjectId)
      .run();
  }
}

export async function getSessionUser(
  request: Request,
): Promise<SessionUser | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const sessionId = await sha256Hex(token);
  const nowIso = new Date().toISOString();

  // One join resolves the session and its subject (student or admin) instead
  // of a session query followed by a second role query.
  const row = await env.DB.prepare(
    `SELECT se.role, se.expires_at,
            s.id AS student_id, s.national_id, s.first_name, s.last_name,
            s.seat_no, s.is_active AS student_active,
            s.membership_start, s.membership_end, s.card_token,
            a.username AS student_username, a.is_default_password,
            ad.id AS admin_id, ad.username AS admin_username,
            ad.display_name AS admin_display_name, ad.role AS admin_role,
            ad.is_active AS admin_active,
            (SELECT GROUP_CONCAT(ar.role, ',')
               FROM admin_roles ar
              WHERE ar.admin_id = ad.id) AS admin_roles
     FROM sessions se
     LEFT JOIN students s
       ON se.role = 'student' AND s.id = se.subject_id
     LEFT JOIN student_accounts a
       ON se.role = 'student' AND a.student_id = s.id
     LEFT JOIN admins ad
       ON se.role = 'admin' AND ad.id = se.subject_id
     WHERE se.id = ?`,
  )
    .bind(sessionId)
    .first<{
      role: string;
      expires_at: string;
      student_id: string | null;
      national_id: string | null;
      first_name: string | null;
      last_name: string | null;
      seat_no: number | null;
      student_active: number | null;
      membership_start: string | null;
      membership_end: string | null;
      card_token: string | null;
      student_username: string | null;
      is_default_password: number | null;
      admin_id: string | null;
      admin_username: string | null;
      admin_display_name: string | null;
      admin_role: string | null;
      admin_active: number | null;
      admin_roles: string | null;
    }>();
  if (!row) return null;

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE id = ?")
      .bind(sessionId)
      .run();
    return null;
  }

  if (row.role === "student") {
    if (!row.student_id || !row.student_active) return null;
    await touchSession(sessionId, nowIso);
    return {
      role: "student",
      sessionId,
      studentId: row.student_id,
      username: row.student_username ?? "",
      firstName: row.first_name ?? "",
      lastName: row.last_name ?? "",
      nationalId: row.national_id ?? "",
      seatNo: row.seat_no ?? 0,
      isDefaultPassword: Boolean(row.is_default_password),
      membershipStart: row.membership_start,
      membershipEnd: row.membership_end,
      cardToken: row.card_token,
    };
  }

  if (row.role === "admin") {
    if (!row.admin_id || !row.admin_active) return null;
    await touchSession(sessionId, nowIso);
    const adminRoles = parseAdminRolesColumn(row.admin_roles, row.admin_role);
    return {
      role: "admin",
      sessionId,
      adminId: row.admin_id,
      username: row.admin_username ?? "",
      displayName: row.admin_display_name ?? "",
      adminRole: row.admin_role ?? "admin",
      adminRoles,
      isPrimary: adminRoles.includes("owner"),
      isDeveloper: adminRoles.includes("developer"),
    };
  }

  return null;
}

/**
 * Records activity on the session, throttled to once every five minutes so a
 * polling board does not turn every request into a write. Failures are
 * ignored: last-seen is diagnostics, never an authorization input.
 */
const LAST_SEEN_WRITE_INTERVAL_MS = 5 * 60 * 1000;
async function touchSession(sessionId: string, nowIso: string): Promise<void> {
  try {
    const threshold = new Date(
      Date.now() - LAST_SEEN_WRITE_INTERVAL_MS,
    ).toISOString();
    await env.DB.prepare(
      `UPDATE sessions SET last_seen_at = ?
       WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < ?)`,
    )
      .bind(nowIso, sessionId, threshold)
      .run();
  } catch (error) {
    console.error("session touch failed", error);
  }
}
