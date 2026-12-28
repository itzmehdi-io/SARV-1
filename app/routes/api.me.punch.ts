import { requireApiActiveStudent, mutationGuard, readJson } from "~/.server/guards";
import { punchStudent } from "~/.server/services/attendance";
import { punchSchema } from "~/shared/schemas";
import { ACTION_LABELS } from "~/shared/attendance";
import { consumeRateLimit } from "~/.server/realtime/rate-limit";
import { clientIp } from "~/.server/session";
import type { PunchAction } from "~/shared/types";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function action({ request }: { request: Request }) {
  if (request.method !== "POST") {
    return json({ ok: false, error: "متد نامعتبر است." }, 405);
  }
  let user;
  try {
    user = await requireApiActiveStudent(request);
  } catch (error) {
    if (error instanceof Response) return error;
    throw error;
  }

  const guard = mutationGuard(request);
  if (guard) {
    return json(guard, 403);
  }

  const limit = await consumeRateLimit(
    `punch:${user.studentId}:${clientIp(request)}`,
    12,
    60_000,
  );
  if (!limit.allowed) {
    return json(
      {
        ok: false,
        error: "تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.",
      },
      429,
    );
  }

  const body = await readJson(request);
  const parsed = punchSchema.safeParse(body);
  if (!parsed.success) {
    return json({ ok: false, error: "درخواست نامعتبر است." }, 400);
  }

  const result = await punchStudent(
    user.studentId,
    parsed.data.action,
    parsed.data.time || undefined,
  );
  if (!result.ok) {
    return json(
      {
        ok: false,
        error: result.error,
        state: result.state,
        date: result.date,
      },
      409,
    );
  }

  return json({
    ok: true,
    state: result.data.state,
    date: result.data.date,
    timeZone: result.data.timeZone,
    already: result.data.already,
    pendingApproval: Boolean(result.data.pendingApproval),
    message: result.data.pendingApproval
      ? "در انتظار تأیید مدیر"
      : result.data.already
      ? "این عمل قبلاً ثبت شده است."
      : result.data.state.pendingAction
        ? `${ACTION_LABELS[parsed.data.action as PunchAction]} ثبت شد و در انتظار تایید مدیر است.`
        : `${ACTION_LABELS[parsed.data.action as PunchAction]} ثبت شد.`,
  });
}

export async function loader() {
  return json({ ok: false, error: "متد نامعتبر است." }, 405);
}
