import { env } from "~/.server/env";
import { toPersianDigits } from "~/shared/persian";
import type { AppNotification } from "~/shared/types";
import { listActiveMessages } from "./messages";
import { listTicketsForAdmin, listTicketsForStudent } from "./support-tickets";

const sortRecent = (items: AppNotification[]) =>
  items.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 100);

/** Notifications shown in the member header: announcements, ticket replies and membership decisions. */
export async function getStudentNotifications(
  studentId: string,
): Promise<AppNotification[]> {
  const [messages, tickets, request] = await Promise.all([
    listActiveMessages({ surface: "member", studentId }),
    listTicketsForStudent(studentId),
    env.DB.prepare(
      `SELECT status, updated_at, created_at FROM registration_requests
       WHERE student_id = ? ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(studentId)
      .first<{ status: string; updated_at: string; created_at: string }>(),
  ]);

  const items: AppNotification[] = [];

  for (const message of messages) {
    const title =
      message.label === "urgent"
        ? "پیام فوری از مدیر"
        : message.label === "important"
          ? "پیام مهم از مدیر"
          : "پیام جدید از مدیر";
    items.push({
      id: `message:${message.id}:${message.createdAt}`,
      title,
      description: message.body,
      date: message.createdAt,
      href: "/me",
      icon: message.label === "urgent" ? "warning" : "message",
    });
  }

  for (const ticket of tickets) {
    const reply = [...ticket.messages]
      .reverse()
      .find((entry) => entry.senderRole === "admin");
    if (!reply) continue;
    items.push({
      id: `ticket:${ticket.id}:${ticket.updatedAt}`,
      title: `پاسخ پشتیبانی به «${ticket.subject}»`,
      description: reply.body,
      date: reply.createdAt,
      href: `/me/support?ticket=${ticket.id}`,
      icon: "message",
    });
  }

  if (
    request &&
    (request.status === "approved" || request.status === "rejected")
  ) {
    const approved = request.status === "approved";
    items.push({
      id: `request:${studentId}:${request.updated_at ?? request.created_at}`,
      title: approved
        ? "درخواست عضویت شما تایید شد"
        : "درخواست عضویت شما رد شد",
      description: approved
        ? "عضویت شما فعال و صندلی شما رزرو شده است."
        : "جزئیات درخواست را در صفحه تمدید عضویت ببینید.",
      date: request.updated_at ?? request.created_at,
      href: "/me/membership",
      icon: approved ? "check-circle" : "warning",
    });
  }

  return sortRecent(items);
}

/** Notifications shown in the admin header: pending reviews and open support tickets. */
export async function getAdminNotifications(): Promise<AppNotification[]> {
  const [counts, tickets] = await Promise.all([
    env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM registration_requests WHERE status = 'pending') AS pending_requests,
         (SELECT MAX(created_at) FROM registration_requests WHERE status = 'pending') AS request_at,
         (SELECT COUNT(*) FROM attendance_sessions WHERE entry_status = 'pending' OR exit_status = 'pending') AS pending_punches,
         (SELECT MAX(updated_at) FROM attendance_sessions WHERE entry_status = 'pending' OR exit_status = 'pending') AS punch_at`,
    ).first<{
      pending_requests: number;
      request_at: string | null;
      pending_punches: number;
      punch_at: string | null;
    }>(),
    listTicketsForAdmin(),
  ]);

  const items: AppNotification[] = [];

  if (counts && counts.pending_requests > 0 && counts.request_at) {
    items.push({
      id: `requests:${counts.pending_requests}:${counts.request_at}`,
      title: `${toPersianDigits(counts.pending_requests)} درخواست ثبت نام در انتظار بررسی`,
      description: "برای بررسی و تایید درخواست‌ها اقدام کنید.",
      date: counts.request_at,
      href: "/admin/requests?status=pending",
      icon: "ticket",
    });
  }
  if (counts && counts.pending_punches > 0 && counts.punch_at) {
    items.push({
      id: `punches:${counts.pending_punches}:${counts.punch_at}`,
      title: `${toPersianDigits(counts.pending_punches)} ثبت حضور در انتظار تایید`,
      description: "ثبت‌های خودکار اعضا را بررسی کنید.",
      date: counts.punch_at,
      href: "/admin/attendance",
      icon: "clock",
    });
  }

  for (const ticket of tickets) {
    // Only member activity is news for the admin: skip closed tickets,
    // tickets awaiting the member, and tickets an admin opened themselves
    // (their first message belongs to the admin).
    if (ticket.status === "done") continue;
    const last = ticket.messages[ticket.messages.length - 1];
    if (!last || last.senderRole !== "student") continue;
    const hasAdminReply = ticket.messages.some(
      (message) => message.senderRole === "admin",
    );
    items.push({
      id: `ticket:${ticket.id}:${ticket.updatedAt}`,
      title: hasAdminReply
        ? `پاسخ عضو به تیکت: ${ticket.subject}`
        : `تیکت پشتیبانی جدید: ${ticket.subject}`,
      description: `${ticket.studentName}: ${last.body}`,
      date: last.createdAt,
      href: `/admin/support?ticket=${ticket.id}`,
      icon: "message",
    });
  }

  return sortRecent(items);
}
