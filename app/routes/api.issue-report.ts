import { fail, mutationGuard, ok, readJson, zodFieldErrors } from "~/.server/guards";
import { clientIp, getSessionUser } from "~/.server/session";
import { consumeRateLimit } from "~/.server/realtime/rate-limit";
import { createTechnicalReport } from "~/.server/services/technical-reports";
import { technicalReportCreateSchema } from "~/shared/schemas";

/**
 * Receives «گزارش مشکل» submissions from the account menu and files them as
 * developer-only technical reports. Available to every signed-in user (members
 * and admins) and never exposed in the member/admin support ticket queues.
 */
export async function action({ request }: { request: Request }) {
  if (request.method !== "POST") {
    return Response.json(
      { ok: false, error: "متد نامعتبر است." },
      { status: 405 },
    );
  }
  const guard = mutationGuard(request);
  if (guard) return Response.json(guard, { status: 403 });

  const user = await getSessionUser(request);
  if (!user) {
    return Response.json(
      { ok: false, error: "برای ثبت گزارش ابتدا وارد حساب کاربری شوید." },
      { status: 401 },
    );
  }

  const actorId = user.role === "admin" ? user.adminId : user.studentId;
  const limit = await consumeRateLimit(
    `issue-report:${user.role}:${actorId}`,
    10,
    10 * 60 * 1000,
  );
  if (!limit.allowed) {
    return Response.json(
      {
        ok: false,
        error: "تعداد گزارش‌های ارسالی زیاد است؛ چند دقیقه بعد دوباره تلاش کنید.",
      },
      { status: 429 },
    );
  }

  const body = await readJson(request);
  if (!body) {
    return Response.json(
      { ok: false, error: "درخواست نامعتبر است." },
      { status: 400 },
    );
  }

  const parsed = technicalReportCreateSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      fail("اطلاعات گزارش معتبر نیست.", zodFieldErrors(parsed.error)),
      { status: 400 },
    );
  }

  const result = await createTechnicalReport({
    actor: user,
    subject: parsed.data.subject,
    body: parsed.data.body,
    ip: clientIp(request),
  });
  if (!result.ok) {
    return Response.json(fail(result.error), { status: 500 });
  }

  return Response.json(
    ok("گزارش شما با موفقیت ثبت شد و برای بخش فنی ارسال شد."),
  );
}
