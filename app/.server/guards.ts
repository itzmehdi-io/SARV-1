import { redirect } from "react-router";
import type { z } from "zod";
import type {
  ActionResult,
  AdminSessionUser,
  StudentSessionUser,
} from "~/shared/types";
import { getSessionUser } from "./session";
import { consumeBurstLimit } from "./realtime/rate-limit";
import { isAllowedOrigin } from "./origin";
import { releaseExpiredSeats } from "./services/membership-seats";
import { getSettings } from "./services/settings";
import { todayLocalDate } from "~/shared/date";
import { membershipState } from "~/shared/membership";

export type FieldErrors = Record<string, string>;

export function fail(
  error: string,
  fieldErrors?: FieldErrors,
): ActionResult {
  return { ok: false, error, ...(fieldErrors ? { fieldErrors } : {}) };
}

export function ok(message?: string): ActionResult {
  return { ok: true, ...(message ? { message } : {}) };
}

export function zodFieldErrors(error: z.ZodError): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_";
    if (!errors[key]) errors[key] = issue.message;
  }
  return errors;
}

export async function requireStudent(
  request: Request,
): Promise<StudentSessionUser> {
  await releaseExpiredSeats();
  const user = await getSessionUser(request);
  if (!user) {
    const url = new URL(request.url);
    const next = `${url.pathname}${url.search}`;
    throw redirect(`/login?next=${encodeURIComponent(next)}`);
  }
  if (user.role !== "student") throw redirect("/admin");
  // Product decision: the default password is the member's national ID and
  // members may keep using it with full panel access (they forget custom
  // passwords). Changing it stays available but optional.
  return user;
}

async function hasActiveMembership(
  user: StudentSessionUser,
): Promise<{ active: boolean; state: "none" | "active" | "expired" }> {
  const settings = await getSettings();
  const today = todayLocalDate(settings.timezone);
  const { state } = membershipState(
    user.membershipStart,
    user.membershipEnd,
    today,
  );
  return { active: state === "active", state };
}

/**
 * Member panel guard: until an admin confirms the membership, only the
 * membership/receipt page is reachable. Every other member route redirects
 * back to the panel home which shows the approval notice.
 */
export async function requireActiveStudent(
  request: Request,
): Promise<StudentSessionUser> {
  const user = await requireStudent(request);
  const { active } = await hasActiveMembership(user);
  if (!active) throw redirect("/me");
  return user;
}

/** JSON-returning variant for member APIs such as attendance punching. */
export async function requireApiActiveStudent(
  request: Request,
): Promise<StudentSessionUser> {
  const user = await requireApiStudent(request);
  const { active } = await hasActiveMembership(user);
  if (!active) {
    throw new Response(
      JSON.stringify({
        ok: false,
        error: "ابتدا عضویت خود را تایید کنید و سپس از خدمات پنل استفاده کنید.",
      }),
      {
        status: 403,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      },
    );
  }
  return user;
}

export async function requireAdmin(
  request: Request,
): Promise<AdminSessionUser> {
  await releaseExpiredSeats();
  const user = await getSessionUser(request);
  if (!user) {
    const url = new URL(request.url);
    const next = `${url.pathname}${url.search}`;
    throw redirect(`/login?next=${encodeURIComponent(next)}`);
  }
  if (user.role !== "admin") throw redirect("/me");
  return user;
}

export async function requireApiStudent(
  request: Request,
): Promise<StudentSessionUser> {
  await releaseExpiredSeats();
  const user = await getSessionUser(request);
  if (!user) {
    throw new Response(
      JSON.stringify({ ok: false, error: "برای انجام این عملیات وارد شوید." }),
      {
        status: 401,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      },
    );
  }
  if (user.role !== "student") {
    throw new Response(
      JSON.stringify({ ok: false, error: "این عملیات مخصوص اعضاست." }),
      {
        status: 403,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      },
    );
  }
  return user;
}

export async function requireApiAdmin(
  request: Request,
): Promise<AdminSessionUser> {
  await releaseExpiredSeats();
  const user = await getSessionUser(request);
  if (!user || user.role !== "admin") {
    throw new Response(
      JSON.stringify({ ok: false, error: "دسترسی غیرمجاز" }),
      {
        status: 401,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      },
    );
  }
  return user;
}

export function isSameOrigin(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }
  // Fail closed: a data-changing request must prove it is same-origin. A
  // browser sends `Origin` on every mutation; when it is omitted, modern
  // browsers still send `Sec-Fetch-Site: same-origin`. Anything else (a
  // missing Origin with no same-origin metadata, or a cross-origin Origin)
  // is refused rather than waved through.
  const requestOrigin = (() => {
    try {
      return new URL(request.url).origin;
    } catch {
      return null;
    }
  })();
  const origin = request.headers.get("Origin");
  if (origin) {
    if (origin === "null") return false;
    return isAllowedOrigin(origin, requestOrigin);
  }
  const site = request.headers.get("Sec-Fetch-Site");
  if (site === "same-origin") return true;
  return false;
}

export function mutationGuard(request: Request): ActionResult | null {
  if (!isSameOrigin(request)) {
    return fail("درخواست نامعتبر است. صفحه را دوباره بارگذاری کنید.");
  }
  return null;
}

/**
 * Anti-spam guard for authenticated panel actions: more than 3 mutations in a
 * 3 second window locks that admin out for 5 seconds.
 */
export async function adminMutationLimit(
  admin: AdminSessionUser,
): Promise<ActionResult | null> {
  const limit = await consumeBurstLimit(`admin-action:${admin.adminId}`);
  if (limit.allowed) return null;
  return fail("تعداد درخواست‌ها بیش از حد مجاز است؛ چند لحظه صبر کنید.");
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function getParam(
  url: URL,
  key: string,
  fallback = "",
): string {
  return (url.searchParams.get(key) ?? fallback).trim();
}

export function getIntParam(
  url: URL,
  key: string,
  fallback: number,
  min = 0,
  max = 100000,
): number {
  const raw = Number(url.searchParams.get(key));
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(raw)));
}
