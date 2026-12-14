import { mutationGuard, readJson, requireApiAdmin } from "~/.server/guards";
import { punchStudent, loadStudentState } from "~/.server/services/attendance";
import { getStudentByCardToken } from "~/.server/services/registrations";
import { getSettings } from "~/.server/services/settings";
import { consumeRateLimit } from "~/.server/realtime/rate-limit";
import { clientIp } from "~/.server/session";
import { ACTION_LABELS, nextActionLabel } from "~/shared/attendance";
import { localDateString, localTimeString } from "~/shared/date";
import { punchSchema } from "~/shared/schemas";
import type { PunchAction } from "~/shared/types";

/**
 * JSON API behind the "کمپ دستغیب" card scanner.
 *
 * The scanner is an admin-only Android app: it logs in with the normal site
 * credentials, holds the session cookie, and talks straight to this endpoint.
 * Two operations, both keyed by the card token printed on the member's card:
 *
 *   {op:"resolve", token}            → who this is and what is next for today
 *   {op:"punch", token, action}      → record entry/exit right now
 *
 * Everything the member side already enforces (order of entry/exit, expired
 * membership, unapproved registration) is enforced here too — `punchStudent`
 * is the same function `/api/me/punch` calls. The only difference is the
 * `byAdmin` flag, which skips the approval queue and tags the row `admin`.
 */

/** Cheap shape check only — `getStudentByCardToken` owns the real validation. */
const TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Cards are printed two ways and the admin picks between them in settings: a
 * Code128 barcode carrying the raw token, or a QR code carrying the
 * `/pass/<token>` link. The camera hands over whatever was printed, so the
 * token has to be dug out of either form — without this, scanning a QR card
 * answers "کارت خوانده نشد" while the same card opens fine on the site.
 */
function tokenFromScan(raw: string): string {
  let value = raw.trim();
  try {
    value = decodeURIComponent(value);
  } catch {
    // A malformed percent-escape is not a reason to reject the scan.
  }
  const marker = "/pass/";
  const at = value.lastIndexOf(marker);
  if (at < 0) return value.trim();
  return value
    .slice(at + marker.length)
    .split(/[?#]/)[0]
    .trim();
}

/** resolve + punch per scan, so ~90 scans a minute per admin. */
const RATE = 180;
const WINDOW_MS = 60_000;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

type ScanBody = {
  op?: unknown;
  token?: unknown;
  action?: unknown;
};

export async function action({ request }: { request: Request }): Promise<Response> {
  if (request.method !== "POST") {
    return json({ ok: false, error: "متد نامعتبر است." }, 405);
  }

  let admin;
  try {
    admin = await requireApiAdmin(request);
  } catch (error) {
    if (error instanceof Response) return error;
    throw error;
  }

  const guard = mutationGuard(request);
  if (guard) return json(guard, 403);

  const limit = await consumeRateLimit(
    `scan:${admin.adminId}:${clientIp(request)}`,
    RATE,
    WINDOW_MS,
  );
  if (!limit.allowed) {
    return json(
      { ok: false, error: "تعداد درخواست‌ها زیاد است. کمی صبر کنید." },
      429,
    );
  }

  const body = (await readJson(request)) as ScanBody | null;
  if (!body || typeof body !== "object") {
    return json({ ok: false, error: "درخواست نامعتبر است." }, 400);
  }

  const token = tokenFromScan(
    typeof body.token === "string" ? body.token : "",
  );
  if (!TOKEN_RE.test(token)) {
    return json({ ok: false, error: "کارت خوانده نشد یا نامعتبر است." }, 400);
  }

  const student = await getStudentByCardToken(token);
  if (!student) {
    return json(
      { ok: false, error: "کارت پیدا نشد یا عضو غیرفعال است." },
      404,
    );
  }

  const settings = await getSettings();
  const date = localDateString(new Date(), settings.timezone);

  if (body.op === "resolve") {
    const state = await loadStudentState(student.id, date);
    return json({
      ok: true,
      student,
      state,
      date,
      timeZone: settings.timezone,
      nextAction: state.nextAction,
      nextLabel: nextActionLabel(state.nextAction),
      pendingLabel: state.pendingAction
        ? ACTION_LABELS[state.pendingAction]
        : null,
    });
  }

  if (body.op === "punch") {
    const parsed = punchSchema.safeParse({ action: body.action, time: "" });
    if (!parsed.success) {
      return json({ ok: false, error: "درخواست نامعتبر است." }, 400);
    }

    // Pass the server's own local time so the punch counts as a manual
    // correction: it is exactly "now", but it is not blocked when the camp is
    // outside working hours — an admin standing at the door decides that.
    const now = new Date();
    const time = localTimeString(now, settings.timezone);

    const result = await punchStudent(
      student.id,
      parsed.data.action as PunchAction,
      time,
      { byAdmin: true },
    );

    if (!result.ok) {
      return json(
        { ok: false, error: result.error, state: result.state, date: result.date },
        409,
      );
    }

    const action = parsed.data.action as PunchAction;
    return json({
      ok: true,
      student,
      state: result.data.state,
      date: result.data.date,
      timeZone: result.data.timeZone,
      already: result.data.already,
      message: result.data.already
        ? "این عمل قبلاً ثبت شده است."
        : `${ACTION_LABELS[action]} ثبت شد.`,
    });
  }

  return json({ ok: false, error: "عملیات نامعتبر است." }, 400);
}

export async function loader(): Promise<Response> {
  return json({ ok: false, error: "متد نامعتبر است." }, 405);
}
