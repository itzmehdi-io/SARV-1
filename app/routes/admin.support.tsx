import type { Route } from "./+types/admin.support";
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
  supportTicketReplySchema,
  supportTicketStatusSchema,
} from "~/shared/schemas";
import { PageHeader } from "~/components/ui";
import { SupportDesk } from "~/components/SupportDesk";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const { listTicketsForAdmin } = await import(
    "~/.server/services/support-tickets"
  );
  const tickets = await listTicketsForAdmin();
  return { tickets };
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

  return fail("عملیات نامعتبر است.");
}

export function meta() {
  return [{ title: "تیکت پشتیبانی | سرو" }];
}

export default function AdminSupport({ loaderData }: Route.ComponentProps) {
  const { tickets } = loaderData;
  return (
    <div>
      <PageHeader
        title="تیکت پشتیبانی"
        description="از این قسمت میتوانید به تیکت های ارسالی توسط اعضا رسیدگی کنید."
      />
      <SupportDesk tickets={tickets} role="admin" />
    </div>
  );
}
