import type { Route } from "./+types/apply";
import { redirect } from "react-router";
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
import { localDateString } from "~/shared/date";
import { membershipState } from "~/shared/membership";
import {
  MembershipPage,
  action as membershipAction,
  loader as membershipLoader,
} from "./me.membership";

type MembershipActionArgs = Parameters<typeof membershipAction>[0];

// The seat/receipt step shares its data and mutation logic with the renewal
// screen; only the surrounding layout and status banner differ. The same route
// also accepts the floating support widget's JSON ticket requests.
/**
 * The legacy standalone onboarding route is kept intact for future changes but
 * disabled: new members land inside the panel at /me/membership instead.
 */
const APPLY_FLOW_ENABLED = false;

export async function action(args: Route.ActionArgs) {
  // The floating support widget still posts its JSON ticket requests here,
  // and locked (unapproved/expired) members depend on it as a support path.
  // Only the standalone onboarding form is disabled, so JSON support must be
  // handled before the redirect or the widget silently breaks.
  const contentType = args.request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return handleSupportAction(args.request);
  }
  if (!APPLY_FLOW_ENABLED) {
    throw redirect("/me/membership");
  }
  return membershipAction(args as unknown as MembershipActionArgs);
}

async function handleSupportAction(request: Request) {
  const user = await requireStudent(request);
  const guard = mutationGuard(request);
  if (guard) return guard;

  const body = await readJson(request);
  if (!body) return fail("درخواست نامعتبر است.");
  const intent =
    typeof (body as { intent?: unknown }).intent === "string"
      ? (body as { intent: string }).intent
      : "";

  // Opening a ticket clears its unread marker; this is not a posted message
  // so it does not count against the ticket rate limit.
  if (intent === "read") {
    const ticketId =
      typeof (body as { ticketId?: unknown }).ticketId === "string"
        ? (body as { ticketId: string }).ticketId
        : "";
    if (!ticketId) return fail("تیکت مشخص نشده است.");
    const { markTicketAsRead } = await import(
      "~/.server/services/support-tickets"
    );
    const marked = await markTicketAsRead({ ticketId, student: user });
    return marked ? ok() : fail("تیکت پیدا نشد.");
  }

  if (intent !== "create" && intent !== "reply") {
    return fail("عملیات نامعتبر است.");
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
    const ticketId = await createTicket({
      student: user,
      category: parsed.data.category,
      subject: parsed.data.subject,
      body: parsed.data.body,
      ip,
    });
    return {
      ok: true as const,
      message: "تیکت شما ارسال شد.",
      data: { ticketId },
    };
  }

  const parsed = supportTicketReplySchema.safeParse(body);
  if (!parsed.success) {
    return fail("پیام معتبر نیست.", zodFieldErrors(parsed.error));
  }
  const { replyToTicket } = await import("~/.server/services/support-tickets");
  const result = await replyToTicket({
    ticketId: parsed.data.ticketId,
    body: parsed.data.body,
    attachments: parsed.data.attachments,
    student: user,
    ip,
  });
  return result.ok ? ok("پاسخ شما ارسال شد.") : fail(result.error);
}

type MembershipLoaderArgs = Parameters<typeof membershipLoader>[0];

export async function loader(args: Route.LoaderArgs) {
  if (!APPLY_FLOW_ENABLED) {
    throw redirect("/me/membership");
  }
  const data = await membershipLoader(args as unknown as MembershipLoaderArgs);
  // Active members belong in the panel — including one with a pending renewal,
  // who follows the request on the renewal page instead of /apply. When the
  // request was just approved, the dashboard shows the success message.
  if (
    data.membership &&
    membershipState(data.membership.start, data.membership.end, data.today)
      .state === "active"
  ) {
    // The request list groups pending first, so `some(approved)` would also
    // match an old approval (or an active member's pending renewal). Only a
    // fresh approval of the newest request, with nothing pending, gets the
    // success toast on the dashboard.
    const latest = [...data.requests].sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) ||
        b.updatedAt.localeCompare(a.updatedAt),
    )[0];
    const approvedToday = Boolean(
      latest &&
        latest.status === "approved" &&
        !data.pending &&
        latest.reviewedAt &&
        localDateString(latest.reviewedAt, data.timezone) === data.today,
    );
    throw redirect(approvedToday ? "/me?approved=1" : "/me");
  }
  return data;
}

export function meta() {
  return [
    {
      title: "انتخاب صندلی و بارگذاری رسید پرداخت | سرو",
    },
  ];
}

export default function ApplyPage(props: Route.ComponentProps) {
  return <MembershipPage loaderData={props.loaderData} standalone />;
}
