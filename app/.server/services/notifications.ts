import { env } from "~/.server/env";
import {
  addDaysToDateString,
  inclusiveDays,
  todayLocalDate,
} from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import type { AppNotification, SupportTicketMessage } from "~/shared/types";
import { listActiveMessages } from "./messages";
import { getSettings } from "./settings";
import { listTicketsForAdmin, listTicketsForStudent } from "./support-tickets";

function messagePreview(message: SupportTicketMessage): string {
  return message.body || (message.attachments.length > 0 ? "فایل پیوست" : "");
}

const sortRecent = (items: AppNotification[]) =>
  items.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 100);

/**
 * Membership reminders: three days before and one day before the membership
 * ends, plus a notice once it has expired. Each stage gets a stable id tied to
 * the end date, so a later reminder or a renewal is treated as a new event.
 */
function membershipNotifications(
  end: string | null,
  today: string,
): AppNotification[] {
  if (!end) return [];
  if (today > end) {
    return [
      {
        id: `membership:expired:${end}`,
        title: "اعتبار عضویت شما به پایان رسیده است",
        description:
          "مدت اعتبار عضویت شما تمام شده است. هر چه زودتر برای تمدید عضویت اقدام کنید.",
        date: `${addDaysToDateString(end, 1)}T00:00:00.000Z`,
        href: "/me/membership",
        icon: "warning",
      },
    ];
  }
  const daysUntilEnd = inclusiveDays(today, end) - 1;
  if (daysUntilEnd !== 3 && daysUntilEnd !== 1) return [];
  return [
    {
      id: `membership:expiring:${end}:${daysUntilEnd}`,
      title: "اعتبار عضویت شما در حال تمام شدن است",
      description: `فقط ${toPersianDigits(daysUntilEnd)} روز تا پایان اعتبار عضویت شما باقی مانده است. هر چه زودتر عضویت خود را تمدید کنید.`,
      date: `${addDaysToDateString(end, -daysUntilEnd)}T00:00:00.000Z`,
      href: "/me/membership",
      icon: "warning",
    },
  ];
}

/** Notifications shown in the member header: announcements, ticket replies and membership decisions. */
export async function getStudentNotifications(
  studentId: string,
): Promise<AppNotification[]> {
  const [messages, tickets, request, membership, settings] = await Promise.all([
    listActiveMessages({ surface: "member", studentId }),
    // Unread-reply tickets only: an old unread reply must not be pushed out
    // of the notification window by newer tickets the member already read.
    listTicketsForStudent(studentId, { unreadReply: true }),
    env.DB.prepare(
      `SELECT status, updated_at, created_at FROM registration_requests
       WHERE student_id = ? ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(studentId)
      .first<{ status: string; updated_at: string; created_at: string }>(),
    env.DB.prepare(
      `SELECT membership_end FROM students WHERE id = ?`,
    )
      .bind(studentId)
      .first<{ membership_end: string | null }>(),
    getSettings(),
  ]);

  const items: AppNotification[] = [
    ...membershipNotifications(
      membership?.membership_end ?? null,
      todayLocalDate(settings.timezone),
    ),
  ];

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
    // Opening the ticket marks the reply as read; a later status change
    // (closing and reopening) must not bring the same reply back as unread.
    if (ticket.studentReadAt && ticket.studentReadAt >= reply.createdAt) {
      continue;
    }
    items.push({
      id: `ticket:${ticket.id}:${reply.id}`,
      title: `پاسخ پشتیبانی به «${ticket.subject}»`,
      description: messagePreview(reply),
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
    // Unread open tickets only, so old unread ones are not buried under
    // newer read/closed tickets in the notification window.
    listTicketsForAdmin({ unread: true }),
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
    // Only unread member activity is news for the admin: skip closed tickets,
    // tickets awaiting the member, tickets an admin opened themselves, and
    // tickets already read after the latest update. Closing and reopening a
    // ticket is an admin action, so it must not notify the admin about itself.
    if (ticket.status !== "open") continue;
    if (ticket.adminReadAt && ticket.adminReadAt >= ticket.updatedAt) continue;
    const last = ticket.messages[ticket.messages.length - 1];
    if (!last || last.senderRole !== "student") continue;
    // Only the very first student message is a new ticket; any later member
    // message (even before the admin has replied) is a reply to that ticket.
    const isNewTicket = ticket.messages.length === 1;
    items.push({
      id: `ticket:${ticket.id}:${last.id}`,
      title: isNewTicket
        ? `تیکت پشتیبانی جدید: ${ticket.subject}`
        : `پاسخ عضو به تیکت: ${ticket.subject}`,
      description: `${ticket.studentName}: ${messagePreview(last)}`,
      date: last.createdAt,
      href: `/admin/support?ticket=${ticket.id}`,
      icon: "message",
    });
  }

  return sortRecent(items);
}
