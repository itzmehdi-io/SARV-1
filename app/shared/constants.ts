export const SESSION_COOKIE = "camp_sid";

export const SITE_NAME = "سامانه هوشمند حضور و غیاب";

export const DEFAULT_CAMP_NAME = SITE_NAME;

/** Fallback issuing body printed on the membership card. */
export const DEFAULT_ORG_NAME = "سازمان ملی پرورش استعداد های درخشان";

export const DEFAULT_TIMEZONE = "Asia/Tehran";

export const WORK_DAYS = [
  { key: "sat", label: "شنبه" },
  { key: "sun", label: "یکشنبه" },
  { key: "mon", label: "دوشنبه" },
  { key: "tue", label: "سه‌شنبه" },
  { key: "wed", label: "چهارشنبه" },
  { key: "thu", label: "پنجشنبه" },
  { key: "fri", label: "جمعه" },
] as const;

export type WorkDayKey = (typeof WORK_DAYS)[number]["key"];

export const DEFAULT_WORK_START = "07:00";
export const DEFAULT_WORK_END = "20:00";

export function defaultWorkHours() {
  return Object.fromEntries(
    WORK_DAYS.map((day) => [
      day.key,
      {
        enabled: false,
        start: DEFAULT_WORK_START,
        end: DEFAULT_WORK_END,
      },
    ]),
  ) as Record<WorkDayKey, { enabled: boolean; start: string; end: string }>;
}

export const TIMEZONE_OPTIONS = [
  "Asia/Tehran",
  "Asia/Baghdad",
  "Asia/Dubai",
  "Asia/Istanbul",
  "UTC",
] as const;

/** Offered as a suggestion in school fields, but any other value is allowed. */
export const SUGGESTED_SCHOOL = "دبیرستان استعداد های درخشان شهید دستغیب 1";

export const DEFAULT_GRADES = ["دهم", "یازدهم", "دوازدهم", "فارغ‌التحصیل"];

export const MAX_SEAT_NUMBER = 9999;

export const PUNCH_ACTIONS = ["entry1", "exit1", "entry2", "exit2"] as const;

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "student.create": "افزودن عضو",
  "student.register": "ثبت نام عضو",
  "student.update": "ویرایش عضو",
  "student.deactivate": "غیرفعال‌سازی عضو",
  "student.activate": "فعال‌سازی عضو",
  "student.reset_password": "بازنشانی رمز عضو",
  "student.change_national_id": "تغییر کد ملی عضو",
  "student.card_token": "بازتولید توکن کارت عضویت",
  "student.membership": "تعیین اعتبار عضویت",
  "student.delete": "حذف عضو",
  "registration.create": "درخواست ثبت نام / تمدید",
  "registration.approve": "تایید درخواست ثبت نام",
  "registration.reject": "رد درخواست ثبت نام",
  "registration.cancel": "لغو درخواست ثبت نام",
  "data.purge": "حذف دسته‌ای داده‌ها",
  "students.import": "ورود اعضا از اکسل",
  "payment.create": "ثبت پرداخت",
  "payment.update": "ویرایش پرداخت",
  "payment.delete": "حذف پرداخت",
  "attendance.create": "ثبت دستی حضور",
  "attendance.update": "اصلاح حضور",
  "attendance.delete": "حذف رکورد حضور",
  "attendance.approve": "تایید حضور",
  "attendance.reject": "رد حضور",
  "settings.update": "تغییر تنظیمات",
  "message.create": "انتشار پیام",
  "message.activate": "فعال‌سازی پیام",
  "message.deactivate": "غیرفعال‌سازی پیام",
  "message.delete": "حذف پیام",
  "admin.login": "ورود ادمین",
  "admin.create": "افزودن مدیر",
  "admin.update": "ویرایش مدیر",
  "admin.password": "تغییر رمز مدیر",
  "admin.delete": "حذف مدیر",
  "admin.role_create": "افزودن نقش مدیر",
  "support_ticket.create": "ثبت تیکت پشتیبانی",
  "support_ticket.reply": "پاسخ به تیکت پشتیبانی",
  "support_ticket.status": "تغییر وضعیت تیکت پشتیبانی",
  "technical_report.create": "ثبت گزارش مشکل فنی",
  "technical_report.reply": "پاسخ به گزارش فنی",
  "technical_report.status": "تغییر وضعیت گزارش فنی",
  "technical_report.delete": "حذف گزارش فنی",
};

/** Quick membership ranges offered in the admin approval calendar. */
export const MEMBERSHIP_QUICK_DAYS = [30, 60, 90] as const;

/** Hard limit for an uploaded payment receipt (raw bytes, before base64). */
export const MAX_RECEIPT_BYTES = 1_000_000;

export const ALLOWED_RECEIPT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

/** Hard limit for support chat attachments (raw bytes, before base64). */
export const MAX_SUPPORT_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_SUPPORT_ATTACHMENTS = 5;

/**
 * Total bytes one member may keep in ticket attachments. The per-message cap
 * bounds a single message, not a member: without this a determined account
 * could grow the database — and every backup of it — without limit.
 */
export const MAX_MEMBER_ATTACHMENT_BYTES = 50 * 1024 * 1024;

/** Categories a member can pick when opening a support ticket. */
export const SUPPORT_TICKET_CATEGORIES = [
  "حسابداری",
  "ثبت نام",
  "عمومی",
] as const;
export type SupportTicketCategory = (typeof SUPPORT_TICKET_CATEGORIES)[number];
export const DEFAULT_SUPPORT_TICKET_CATEGORY: SupportTicketCategory = "عمومی";

/** Developer-only issue reports filed from the account menu. */
export const TECHNICAL_REPORT_FILTER = "technical";
export const TECHNICAL_REPORT_CATEGORY = "گزارش فنی";
/** Prefix used for technical report ids in the developer support desk UI. */
export const TECHNICAL_TICKET_PREFIX = "technical:";
