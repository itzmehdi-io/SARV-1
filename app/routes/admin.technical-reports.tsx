import type { Route } from "./+types/admin.technical-reports";
import {
  adminMutationLimit,
  fail,
  mutationGuard,
  ok,
  readJson,
  requireAdmin,
  zodFieldErrors,
} from "~/.server/guards";
import { clientIp } from "~/.server/session";
import {
  deleteTechnicalReport,
  getTechnicalReportCounts,
  listTechnicalReportsForDeveloper,
  markTechnicalReportAsRead,
  replyToTechnicalReport,
  setTechnicalReportStatus,
} from "~/.server/services/technical-reports";
import { canAccessTechnicalReports } from "~/shared/admin-roles";
import {
  technicalReportReplySchema,
  technicalReportStatusSchema,
} from "~/shared/schemas";
import { PageHeader } from "~/components/ui";
import { TechnicalReportsDesk } from "~/components/TechnicalReportsDesk";

export async function loader({ request }: Route.LoaderArgs) {
  const admin = await requireAdmin(request);
  if (!canAccessTechnicalReports(admin)) {
    throw new Response(
      "این بخش فقط برای مدیر اصلی و توسعه‌دهنده در دسترس است.",
      { status: 403 },
    );
  }
  const [reports, counts] = await Promise.all([
    listTechnicalReportsForDeveloper(),
    getTechnicalReportCounts(),
  ]);
  return { reports, counts };
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  if (!canAccessTechnicalReports(admin)) {
    return fail("این بخش فقط برای مدیر اصلی و توسعه‌دهنده در دسترس است.");
  }
  const guard = mutationGuard(request);
  if (guard) return guard;

  const ip = clientIp(request);
  const body = await readJson(request);
  if (!body) return fail("درخواست نامعتبر است.");
  const intent =
    typeof (body as { intent?: unknown }).intent === "string"
      ? (body as { intent: string }).intent
      : "";

  if (intent === "read") {
    const reportId =
      typeof (body as { reportId?: unknown }).reportId === "string"
        ? (body as { reportId: string }).reportId.trim()
        : "";
    if (!reportId) return fail("گزارش مشخص نشده است.");
    const marked = await markTechnicalReportAsRead({ reportId, admin });
    return marked ? ok() : fail("گزارش پیدا نشد.");
  }

  const limited = await adminMutationLimit(admin);
  if (limited) return limited;

  if (intent === "reply") {
    const parsed = technicalReportReplySchema.safeParse(body);
    if (!parsed.success) {
      return fail("متن پاسخ معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const result = await replyToTechnicalReport({
      reportId: parsed.data.reportId,
      body: parsed.data.body,
      admin,
      ip,
    });
    return result.ok ? ok("پاسخ ارسال شد.") : fail(result.error);
  }

  if (intent === "status") {
    const parsed = technicalReportStatusSchema.safeParse(body);
    if (!parsed.success) {
      return fail("وضعیت انتخاب‌شده معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const result = await setTechnicalReportStatus({
      reportId: parsed.data.reportId,
      status: parsed.data.status,
      admin,
      ip,
    });
    return result.ok ? ok("وضعیت گزارش تغییر کرد.") : fail(result.error);
  }

  if (intent === "delete") {
    const reportId =
      typeof (body as { reportId?: unknown }).reportId === "string"
        ? (body as { reportId: string }).reportId.trim()
        : "";
    if (!reportId) return fail("گزارش مشخص نشده است.");
    const result = await deleteTechnicalReport({ reportId, admin, ip });
    return result.ok ? ok("گزارش فنی حذف شد.") : fail(result.error);
  }

  return fail("عملیات نامعتبر است.");
}

export function meta() {
  return [{ title: "گزارش‌های فنی | سرو" }];
}

export default function AdminTechnicalReports({
  loaderData,
}: Route.ComponentProps) {
  const { reports, counts } = loaderData;
  return (
    <div>
      <PageHeader
        title="گزارش‌های فنی"
        description="پیام‌های ارسالی کاربران از بخش «گزارش مشکل» — برای مدیر اصلی و توسعه‌دهنده"
      />
      <TechnicalReportsDesk reports={reports} counts={counts} />
    </div>
  );
}
