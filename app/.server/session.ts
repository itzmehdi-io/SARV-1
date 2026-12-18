import { env } from "~/.server/env";
import { SESSION_COOKIE } from "~/shared/constants";
import type { SessionUser } from "~/shared/types";
import { getSettings } from "./services/settings";
import { randomToken, sha256Hex } from "./password";

type SessionRow = {
  id: string;
  role: string;
  subject_id: string;
  created_at: string;
  expires_at: string;
};

type StudentSessionRow = {
  id: string;
  national_id: string;
  first_name: string;
  last_name: string;
  seat_no: number;
  is_active: number;
  username: string;
  is_default_password: number;
  membership_start: string | null;
  membership_end: string | null;
  card_token: string | null;
};

type AdminSessionRow = {
  id: string;
  username: string;
  display_name: string;
  role: string;
  is_active: number;
};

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
  maxAgeSeconds: number,
  secure: boolean,
): string {
  const base = `${SESSION_COOKIE}=${token ?? ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? maxAgeSeconds : 0}`;
  return secure ? `${base}; Secure` : base;
}

export function isSecureRequest(request: Request): boolean {
  return new URL(request.url).protocol === "https:";
}

export function clientIp(request: Request): string {
  // `server.mjs` overwrites X-Forwarded-For from the socket address for direct
  // connections and nginx replaces it with `$remote_addr`, so the first entry
  // is the real client. The Cloudflare header is only a fallback.
  const forwarded = request.headers
    .get("X-Forwarded-For")
    ?.split(",")[0]
    ?.trim();
  if (forwarded) return forwarded;
  const cf = request.headers
    .get("CF-Connecting-IP")
    ?.split(",")[0]
    ?.trim();
  return cf || "local";
}

export async function createSession(
  role: "student" | "admin",
  subjectId: string,
  request: Request,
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
    cookie: serializeSessionCookie(token, maxAge, isSecureRequest(request)),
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

  const session = await env.DB.prepare(
    "SELECT id, role, subject_id, created_at, expires_at FROM sessions WHERE id = ?",
  )
    .bind(sessionId)
    .first<SessionRow>();
  if (!session) return null;

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE id = ?")
      .bind(sessionId)
      .run();
    return null;
  }

  if (session.role === "student") {
    const row = await env.DB.prepare(
      `SELECT s.id, s.national_id, s.first_name, s.last_name, s.seat_no, s.is_active,
              s.membership_start, s.membership_end, s.card_token,
              a.username, a.is_default_password
       FROM students s
       JOIN student_accounts a ON a.student_id = s.id
       WHERE s.id = ?`,
    )
      .bind(session.subject_id)
      .first<StudentSessionRow>();
    if (!row || !row.is_active) return null;
    return {
      role: "student",
      sessionId,
      studentId: row.id,
      username: row.username,
      firstName: row.first_name,
      lastName: row.last_name,
      nationalId: row.national_id,
      seatNo: row.seat_no,
      isDefaultPassword: Boolean(row.is_default_password),
      membershipStart: row.membership_start,
      membershipEnd: row.membership_end,
      cardToken: row.card_token,
    };
  }

  if (session.role === "admin") {
    const row = await env.DB.prepare(
      "SELECT id, username, display_name, role, is_active FROM admins WHERE id = ?",
    )
      .bind(session.subject_id)
      .first<AdminSessionRow>();
    if (!row || !row.is_active) return null;
    return {
      role: "admin",
      sessionId,
      adminId: row.id,
      username: row.username,
      displayName: row.display_name,
      adminRole: row.role,
      isPrimary: row.role === "owner",
    };
  }

  return null;
}
