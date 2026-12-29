import type { Route } from "./+types/me.support";
import { useNavigate } from "react-router";
import {
  fail,
  mutationGuard,
  ok,
  readJson,
  requireStudent,
  zodFieldErrors,
} from "~/.server/guards";
import { clientIp } from "~/.server/session";
import { consumeRateLimit } from "~/.server/realtime/rate-limit";
import {
  supportTicketCreateSchema,
  supportTicketReplySchema,
} from "~/shared/schemas";
import { TECHNICAL_TICKET_PREFIX } from "~/shared/constants";
import { PageHeader } from "~/components/ui";
import { SupportDesk } from "~/components/SupportDesk";

const PAGE_SIZE = 20;

export async function loader({ request }: Route.LoaderArgs) {
  // Support stays open to locked (unapproved/expired) members — it is their
  // only way to ask about approval/renewal — so requireStudent, not active.
  const user = await requireStudent(request);
  const {
    listTicketsPageForStudent,
    countOpenTicketsForStudent,
    getSupportTicketById,
  } = await import("~/.server/services/support-tickets");
  const url = new URL(request.url);
  const requestedPage = Math.floor(Number(url.searchParams.get("page") ?? 1));
  const q = (url.searchParams.get("q") ?? "").slice(0, 120);
  const [result, openTotal] = await Promise.all([
    listTicketsPageForStudent(user.studentId, {
      page:
        Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1,
      pageSize: PAGE_SIZE,
      q,
    }),
    countOpenTicketsForStudent(user.studentId),
  ]);
  // Notification deep links (?ticket=<id>) open their ticket even when it
  // falls outside the page/search being shown.
  const ticketParam = url.searchParams.get("ticket");
  let tickets = result.tickets;
  if (ticketParam && !tickets.some((ticket) => ticket.id === ticketParam)) {
    const linked = await getSupportTicketById(ticketParam, user.studentId);
    if (linked) tickets = [linked, ...tickets];
  }
  return {
    tickets,
    page: result.page,
    pages: result.pages,
    total: result.total,
    openTotal,
    q,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const user = await requireStudent(request);
  const guard = mutationGuard(request);
  if (guard) return guard;

  const body = await readJson(request);
  if (!body) return fail("درخواست نامعتبر است.");
  const intent =
    typeof (body as { intent?: unknown }).intent === "string"
      ? (body as { intent: string }).intent
      : "";

  // Opening a ticket clears its unread badge; it is a read marker, not a
  // message, so it does not count against the posting rate limit.
  if (intent === "read") {
    const ticketId =
      typeof (body as { ticketId?: unknown }).ticketId === "string"
        ? (body as { ticketId: string }).ticketId
        : "";
    if (!ticketId) return fail("تیکت مشخص نشده است.");
    if (ticketId.startsWith(TECHNICAL_TICKET_PREFIX)) {
      const { markTechnicalReportAsReadForReporter } = await import(
        "~/.server/services/technical-reports"
      );
      const marked = await markTechnicalReportAsReadForReporter({
        reportId: ticketId.slice(TECHNICAL_TICKET_PREFIX.length),
        studentId: user.studentId,
      });
      return marked ? ok() : fail("تیکت پیدا نشد.");
    }
    const { markTicketAsRead } = await import(
      "~/.server/services/support-tickets"
    );
    const marked = await markTicketAsRead({ ticketId, student: user });
    return marked ? ok() : fail("تیکت پیدا نشد.");
  }

  const ip = clientIp(request);
  const limit = await consumeRateLimit(
    `support-ticket:${user.studentId}:${ip}`,
    20,
    10 * 60 * 1000,
  );
  if (!limit.allowed) {
    return fail(
      "تعداد پیام‌های اخیر شما زیاد است. چند دقیقه بعد دوباره تلاش کنید.",
    );
  }

  if (intent === "create") {
    const parsed = supportTicketCreateSchema.safeParse(body);
    if (!parsed.success) {
      return fail("اطلاعات تیکت معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const { createTicket } = await import("~/.server/services/support-tickets");
    await createTicket({
      student: user,
      category: parsed.data.category,
      subject: parsed.data.subject,
      body: parsed.data.body,
      ip,
    });
    return ok("تیکت شما ارسال شد.");
  }

  if (intent === "reply") {
    const parsed = supportTicketReplySchema.safeParse(body);
    if (!parsed.success) {
      return fail("پیام معتبر نیست.", zodFieldErrors(parsed.error));
    }
    if (parsed.data.ticketId.startsWith(TECHNICAL_TICKET_PREFIX)) {
      if (parsed.data.attachments.length > 0) {
        return fail("ارسال پیوست برای گزارش فنی پشتیبانی نمی‌شود.");
      }
      const { replyToTechnicalReportAsReporter } = await import(
        "~/.server/services/technical-reports"
      );
      const result = await replyToTechnicalReportAsReporter({
        reportId: parsed.data.ticketId.slice(TECHNICAL_TICKET_PREFIX.length),
        body: parsed.data.body,
        student: user,
        ip,
      });
      return result.ok ? ok("پاسخ شما ارسال شد.") : fail(result.error);
    }
    const { replyToTicket } = await import(
      "~/.server/services/support-tickets"
    );
    const result = await replyToTicket({
      ticketId: parsed.data.ticketId,
      body: parsed.data.body,
      attachments: parsed.data.attachments,
      student: user,
      ip,
    });
    return result.ok ? ok("پاسخ شما ارسال شد.") : fail(result.error);
  }

  return fail("عملیات نامعتبر است.");
}

export function meta() {
  return [{ title: "تیکت پشتیبانی | سرو" }];
}

export default function MemberSupport({ loaderData }: Route.ComponentProps) {
  const { tickets, page, pages, total, openTotal, q } = loaderData;
  const navigate = useNavigate();
  const go = (next: { page?: number; q?: string }) => {
    const params = new URLSearchParams();
    const nextQ = next.q ?? q;
    if (nextQ) params.set("q", nextQ);
    if ((next.page ?? 1) > 1) params.set("page", String(next.page));
    const query = params.toString();
    navigate(query ? `/me/support?${query}` : "/me/support");
  };
  return (
    <div>
      <PageHeader
        title="تیکت پشتیبانی"
        description="ارسال و پیگیری درخواست‌های پشتیبانی"
      />
      <SupportDesk
        tickets={tickets}
        role="student"
        openTotal={openTotal}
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
