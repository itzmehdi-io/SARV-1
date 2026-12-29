import type { Route } from "./+types/admin.support";
import { redirect, useNavigate } from "react-router";
import { canAccessTechnicalReports } from "~/shared/admin-roles";
import {
  SUPPORT_TICKET_CATEGORIES,
  TECHNICAL_REPORT_FILTER,
} from "~/shared/constants";
import { countUnreadTechnicalReportsForDeveloper } from "~/.server/services/technical-reports";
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
  adminTicketCreateSchema,
  supportTicketReplySchema,
  supportTicketStatusSchema,
} from "~/shared/schemas";
import { LinkButton, PageHeader } from "~/components/ui";
import { toPersianDigits } from "~/shared/persian";
import { SupportDesk } from "~/components/SupportDesk";

const PAGE_SIZE = 20;

export async function loader({ request }: Route.LoaderArgs) {
  const admin = await requireAdmin(request);
  const {
    listTicketsPageForAdmin,
    getAdminTicketCounts,
    getSupportTicketById,
  } = await import("~/.server/services/support-tickets");
  const { listStudentOptions } = await import("~/.server/services/students");
  const url = new URL(request.url);
  const rawCategory = url.searchParams.get("category") ?? "all";
  const canViewTechnicalReports = canAccessTechnicalReports(admin);
  // «گزارش‌های فنی» is restricted to the owner and developers. The dedicated
  // route enforces the same guard; other admins fall back to the normal ticket
  // list instead of ever seeing the filter or its data.
  if (rawCategory === TECHNICAL_REPORT_FILTER) {
    if (canViewTechnicalReports) return redirect("/admin/technical-reports");
  }
  const category =
    rawCategory === "unread" ||
    (SUPPORT_TICKET_CATEGORIES as readonly string[]).includes(rawCategory)
      ? rawCategory
      : "all";
  const requestedPage = Math.floor(Number(url.searchParams.get("page") ?? 1));
  const q = (url.searchParams.get("q") ?? "").slice(0, 120);
  const [result, studentOptions, counts, technicalUnread] = await Promise.all([
    listTicketsPageForAdmin({
      ...(category === "all"
        ? {}
        : category === "unread"
          ? { unread: true }
          : { category }),
      page:
        Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1,
      pageSize: PAGE_SIZE,
      q,
    }),
    listStudentOptions(true),
    getAdminTicketCounts(),
    canViewTechnicalReports
      ? countUnreadTechnicalReportsForDeveloper()
      : Promise.resolve(0),
  ]);
  // A notification deep link (?ticket=<id>) must open its ticket even when
  // pagination/search puts it outside the page being shown.
  const ticketParam = url.searchParams.get("ticket");
  let tickets = result.tickets;
  if (ticketParam && !tickets.some((ticket) => ticket.id === ticketParam)) {
    const linked = await getSupportTicketById(ticketParam);
    if (linked) tickets = [linked, ...tickets];
  }
  return {
    tickets,
    category,
    studentOptions,
    counts,
    canDeleteTicket: admin.isPrimary,
    canViewTechnicalReports,
    technicalUnread,
    page: result.page,
    pages: result.pages,
    total: result.total,
    q,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const guard = mutationGuard(request);
  if (guard) return guard;

  const ip = clientIp(request);
  const body = await readJson(request);
  if (!body) return fail("درخواست نامعتبر است.");
  const intent =
    typeof (body as { intent?: unknown }).intent === "string"
      ? (body as { intent: string }).intent
      : "";

  // Opening a ticket clears its unread badge. It is a lightweight read marker,
  // so it bypasses the burst limit that guards admin replies and status edits.
  if (intent === "read") {
    const ticketId =
      typeof (body as { ticketId?: unknown }).ticketId === "string"
        ? (body as { ticketId: string }).ticketId
        : "";
    if (!ticketId) return fail("تیکت مشخص نشده است.");
    const { markTicketAsRead } = await import(
      "~/.server/services/support-tickets"
    );
    const marked = await markTicketAsRead({ ticketId, admin });
    return marked ? ok() : fail("تیکت پیدا نشد.");
  }

  const limited = await adminMutationLimit(admin);
  if (limited) return limited;

  if (intent === "create") {
    const parsed = adminTicketCreateSchema.safeParse(body);
    if (!parsed.success) {
      return fail("اطلاعات تیکت معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const { getTicketStudent } = await import("~/.server/services/students");
    const student = await getTicketStudent(parsed.data.studentId);
    if (!student) return fail("عضو پیدا نشد.");
    const { createAdminTicket } = await import(
      "~/.server/services/support-tickets"
    );
    await createAdminTicket({
      student: {
        studentId: student.id,
        username: student.username,
        firstName: student.firstName,
        lastName: student.lastName,
      },
      admin,
      category: parsed.data.category,
      subject: parsed.data.subject,
      body: parsed.data.body,
      ip,
    });
    return ok("تیکت برای عضو ایجاد شد.");
  }

  if (intent === "reply") {
    const parsed = supportTicketReplySchema.safeParse(body);
    if (!parsed.success) {
      return fail("پیام معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const { replyToTicket } = await import(
      "~/.server/services/support-tickets"
    );
    const result = await replyToTicket({
      ticketId: parsed.data.ticketId,
      body: parsed.data.body,
      attachments: parsed.data.attachments,
      admin,
      ip,
    });
    return result.ok ? ok("پاسخ ارسال شد.") : fail(result.error);
  }

  if (intent === "status") {
    const parsed = supportTicketStatusSchema.safeParse(body);
    if (!parsed.success) {
      return fail("وضعیت انتخاب‌شده معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const { setTicketStatus } = await import(
      "~/.server/services/support-tickets"
    );
    const changed = await setTicketStatus({
      ticketId: parsed.data.ticketId,
      status: parsed.data.status,
      admin,
      ip,
    });
    if (!changed) return fail("تیکت پیدا نشد.");
    return ok("وضعیت تیکت تغییر کرد.");
  }

  if (intent === "delete") {
    const ticketId =
      typeof (body as { ticketId?: unknown }).ticketId === "string"
        ? (body as { ticketId: string }).ticketId.trim()
        : "";
    if (!ticketId) return fail("تیکت مشخص نشده است.");
    const { deleteTicket } = await import("~/.server/services/support-tickets");
    const result = await deleteTicket({ ticketId, admin, ip });
    return result.ok ? ok("تیکت و همه محتوای آن حذف شد.") : fail(result.error);
  }

  return fail("عملیات نامعتبر است.");
}

export function meta() {
  return [{ title: "تیکت پشتیبانی | سرو" }];
}

export default function AdminSupport({ loaderData }: Route.ComponentProps) {
  const {
    tickets,
    category,
    studentOptions,
    counts,
    canDeleteTicket,
    canViewTechnicalReports,
    technicalUnread,
    page,
    pages,
    total,
    q,
  } = loaderData;
  const navigate = useNavigate();
  const go = (next: { category?: string; page?: number; q?: string }) => {
    const params = new URLSearchParams();
    const nextCategory = next.category ?? category;
    const nextQ = next.q ?? q;
    if (nextCategory !== "all") params.set("category", nextCategory);
    if (nextQ) params.set("q", nextQ);
    if ((next.page ?? 1) > 1) params.set("page", String(next.page));
    const query = params.toString();
    navigate(query ? `/admin/support?${query}` : "/admin/support");
  };
  return (
    <div>
      <PageHeader
        title="تیکت پشتیبانی"
        description="رسیدگی به تیکت‌های ارسالی اعضا"
        actions={
          canViewTechnicalReports ? (
            <LinkButton
              to="/admin/technical-reports"
              variant="outline"
              icon="warning"
            >
              گزارش‌های فنی
              {technicalUnread > 0
                ? ` (${toPersianDigits(technicalUnread)})`
                : ""}
            </LinkButton>
          ) : undefined
        }
      />
      <SupportDesk
        tickets={tickets}
        role="admin"
        canDeleteTicket={canDeleteTicket}
        studentOptions={studentOptions}
        category={category}
        onCategoryChange={(next) => go({ category: next, page: 1 })}
        openTotal={counts.open}
        unreadTotal={counts.unread}
        page={page}
        pages={pages}
        total={total}
        onPageChange={(next) => go({ page: next })}
        searchQuery={q}
        onSearchChange={(next) => go({ q: next, page: 1 })}
      />
    </div>
  );
}
