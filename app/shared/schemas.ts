import { z } from "zod";
import {
  DEFAULT_SUPPORT_TICKET_CATEGORY,
  MAX_SEAT_NUMBER,
  MAX_SUPPORT_ATTACHMENT_BYTES,
  MAX_SUPPORT_ATTACHMENTS,
  PUNCH_ACTIONS,
  SUPPORT_TICKET_CATEGORIES,
  TIMEZONE_OPTIONS,
  WORK_DAYS,
} from "./constants";
import {
  isCardNumber,
  isSheba,
  normalizeCardNumber,
  normalizeNationalId,
  normalizeSheba,
  toAsciiDigits,
} from "./persian";
import {
  CAMP_GALLERY_MAX_DATA_URL,
  CAMP_GALLERY_MAX_IMAGES,
  CAMP_INTRO_MAX_BOXES,
} from "./camp-intro";
import { CLOCK_TIME_MESSAGE, CLOCK_TIME_RE, clockToMinutes } from "./time";

const persianText = (label: string, max = 60) =>
  z
    .string({ required_error: `${label} الزامی است` })
    .trim()
    .min(2, `${label} باید حداقل ۲ حرف باشد`)
    .max(max, `${label} بیش از حد طولانی است`);

const optionalText = (max = 120) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().max(max, "متن وارد شده بیش از حد طولانی است").optional(),
  );

export const nationalIdField = z
  .string({ required_error: "کد ملی الزامی است" })
  .transform((v) => normalizeNationalId(v))
  .refine((v) => /^\d{10}$/.test(v), "کد ملی باید ۱۰ رقم باشد");

const phoneField = z.preprocess(
  (v) => (typeof v === "string" ? toAsciiDigits(v).replace(/[\s-]/g, "") : v),
  z
    .union([
      z.literal(""),
      z.string().regex(/^09\d{9}$/, "شماره تماس باید ۱۱ رقم و با ۰۹ شروع شود"),
    ])
    .optional(),
);

/** Normalizes a string of Persian/Arabic digits and thousands separators to a number. */
const digitNumber = (schema: z.ZodNumber) =>
  z.preprocess((value) => {
    if (typeof value === "string") {
      const ascii = toAsciiDigits(value).replace(/[٬,\s]/g, "");
      if (ascii === "") return Number.NaN;
      return Number(ascii);
    }
    return value;
  }, schema);

const seatNoField = digitNumber(
  z
    .number({ invalid_type_error: "شماره صندلی باید عدد باشد" })
    .int("شماره صندلی باید عدد صحیح باشد")
    .min(1, "شماره صندلی باید بزرگ‌تر از صفر باشد")
    .max(MAX_SEAT_NUMBER, "شماره صندلی نامعتبر است"),
);

/**
 * Seat is optional when an admin creates/edits/imports a member: a blank
 * value means "no seat yet", stored as seat_no = 0 (the same convention
 * self-registration uses; the unique seat index ignores 0). A filled value
 * must still be a valid seat number.
 */
const optionalSeatNoField = z.preprocess(
  (value) =>
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
      ? 0
      : value,
  z.union([z.literal(0), seatNoField]),
);

const moneyNumber = (positiveMessage: string) =>
  z.preprocess(
    (value) => {
      if (typeof value === "string") {
        const ascii = toAsciiDigits(value).replace(/[٬,\s]/g, "");
        return ascii === "" ? value : Number(ascii);
      }
      return value;
    },
    z
      .number({ invalid_type_error: "مبلغ باید عدد باشد" })
      .int("مبلغ باید عدد صحیح باشد")
      .positive(positiveMessage)
      .max(1_000_000_000_000, "مبلغ وارد شده بیش از حد بزرگ است"),
  );

const dateField = z.preprocess(
  (value) => (typeof value === "string" ? toAsciiDigits(value.trim()) : value),
  z
    .string({ required_error: "تاریخ الزامی است" })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ نامعتبر است")
    .refine((v) => {
      const [y, m, d] = v.split("-").map(Number);
      if (y < 1900 || y > 2100) return false;
      const dt = new Date(Date.UTC(y, m - 1, d));
      return (
        dt.getUTCFullYear() === y &&
        dt.getUTCMonth() === m - 1 &&
        dt.getUTCDate() === d
      );
    }, "تاریخ نامعتبر است"),
);

/** قالب ۲۴ ساعته: ۰۰:۰۰ تا ۲۳:۵۹ و همچنین ۲۴:۰۰ به‌عنوان پایان روز. */
const clockTimePattern = CLOCK_TIME_RE;
const clockTimeMessage = CLOCK_TIME_MESSAGE;

const timeField = z.preprocess(
  (value) => (typeof value === "string" ? toAsciiDigits(value.trim()) : value),
  z.string().regex(clockTimePattern, clockTimeMessage),
);

/**
 * An entry cannot be the end-of-day marker: `24:00` resolves to the next
 * day's midnight, which would make a same-day exit impossible.
 */
const entryTimeField = timeField.refine(
  (value) => value !== "24:00",
  "ساعت ورود نمی‌تواند ۲۴:۰۰ باشد",
);

export const loginSchema = z.object({
  username: z
    .string({ required_error: "نام کاربری الزامی است" })
    .trim()
    .min(1, "نام کاربری الزامی است")
    .max(60),
  password: z
    .string({ required_error: "رمز عبور الزامی است" })
    .min(1, "رمز عبور الزامی است")
    .max(200),
  remember: z.boolean().optional(),
});

export const studentCreateSchema = z.object({
  nationalId: nationalIdField,
  firstName: persianText("نام"),
  lastName: persianText("نام خانوادگی"),
  phone: phoneField.transform((v) => (v ? v : null)),
  grade: optionalText(40).transform((v) => v ?? null),
  school: optionalText(120).transform((v) => v ?? null),
  seatNo: optionalSeatNoField,
});

export const studentUpdateSchema = studentCreateSchema.omit({
  nationalId: true,
});

/**
 * Self-registration: no password is chosen. The national ID becomes both the
 * username and the default password.
 */
export const registerSchema = z.object({
  nationalId: nationalIdField,
  firstName: persianText("نام"),
  lastName: persianText("نام خانوادگی"),
  phone: phoneField
    .transform((v) => (v ? v : null))
    .refine((v): v is string => Boolean(v), "شماره تماس الزامی است."),
  grade: z
    .string({ required_error: "پایه تحصیلی را انتخاب کنید." })
    .trim()
    .min(1, "پایه تحصیلی را انتخاب کنید.")
    .max(40, "پایه تحصیلی نامعتبر است."),
  school: z
    .string({ required_error: "نام مدرسه را وارد کنید." })
    .trim()
    .min(2, "نام مدرسه را وارد کنید.")
    .max(120, "نام مدرسه نامعتبر است."),
});

/** Seat + note submitted together with the payment receipt. */
export const registrationRequestSchema = z.object({
  seatNo: seatNoField,
  note: optionalText(300).transform((v) => v ?? null),
});

export const membershipEndSchema = z.object({
  end: dateField,
});

export const approveRequestSchema = z.object({
  end: dateField,
  amount: moneyNumber("مبلغ پرداختی باید بزرگ‌تر از صفر باشد"),
  paidOn: dateField,
  note: optionalText(300).transform((v) => v ?? null),
});

export const rejectRequestSchema = z.object({
  adminNote: z
    .string({ required_error: "توضیح رد درخواست الزامی است" })
    .trim()
    .min(3, "توضیح رد درخواست را کامل‌تر بنویسید")
    .max(300, "توضیح بیش از حد طولانی است"),
});

export const paymentSchema = z.object({
  studentId: z.string().min(1, "عضو را انتخاب کنید"),
  amount: moneyNumber("مبلغ باید بزرگ‌تر از صفر باشد"),
  paidOn: dateField,
  note: optionalText(300).transform((v) => v ?? null),
});

/** Editing an existing payment: the student never changes, only the record. */
export const paymentUpdateSchema = z.object({
  amount: moneyNumber("مبلغ باید بزرگ‌تر از صفر باشد"),
  paidOn: dateField,
  note: optionalText(300).transform((v) => v ?? null),
});

export const punchSchema = z
  .object({
    action: z.enum(PUNCH_ACTIONS),
    time: z.union([z.literal(""), timeField]).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action.startsWith("entry") && data.time === "24:00") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["time"],
        message: "ساعت ورود نمی‌تواند ۲۴:۰۰ باشد",
      });
    }
  });

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, "رمز فعلی الزامی است").max(200),
    newPassword: z
      .string()
      .min(8, "رمز جدید باید حداقل ۸ کاراکتر باشد")
      .max(128, "رمز جدید بیش از حد طولانی است"),
    confirmPassword: z.string().min(1, "تکرار رمز جدید الزامی است"),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "رمز جدید و تکرار آن یکسان نیستند",
    path: ["confirmPassword"],
  })
  .refine((d) => d.newPassword !== d.currentPassword, {
    message: "رمز جدید نباید با رمز فعلی یکسان باشد",
    path: ["newPassword"],
  });

export const attendanceCreateSchema = z
  .object({
    studentId: z.string().min(1, "عضو را انتخاب کنید"),
    date: dateField,
    // An empty entry time means "now" is resolved on the server; manual
    // entries still carry an explicit clock value.
    entryTime: z.union([z.literal(""), entryTimeField]),
    exitTime: z.union([z.literal(""), timeField]).optional(),
  })
  .refine(
    (d) =>
      !d.exitTime ||
      !d.entryTime ||
      clockToMinutes(d.exitTime) > clockToMinutes(d.entryTime),
    {
      message: "ساعت خروج باید بعد از ساعت ورود باشد",
      path: ["exitTime"],
    },
  );

export const attendanceUpdateSchema = z
  .object({
    id: z.string().min(1),
    entryTime: entryTimeField,
    // Empty exitTime clears the exit unless `exitNow` asks the server to
    // stamp the current camp-local time.
    exitTime: z.union([z.literal(""), timeField]).optional(),
    exitNow: z.boolean().optional(),
  })
  .refine(
    (d) =>
      d.exitNow ||
      !d.exitTime ||
      clockToMinutes(d.exitTime) > clockToMinutes(d.entryTime),
    {
      message: "ساعت خروج باید بعد از ساعت ورود باشد",
      path: ["exitTime"],
    },
  );

/** Approve or reject a self-punch that is waiting for admin review. */
export const punchReviewSchema = z.object({
  id: z.string().min(1, "رکورد مشخص نشده است"),
  action: z.enum(PUNCH_ACTIONS),
});

const clockField = z.preprocess(
  (value) => (typeof value === "string" ? toAsciiDigits(value.trim()) : value),
  z.string().regex(clockTimePattern, clockTimeMessage),
);

const workDaySchema = z
  .object({
    enabled: z.boolean(),
    start: clockField,
    end: clockField,
  })
  .refine(
    (day) =>
      !day.enabled || clockToMinutes(day.start) < clockToMinutes(day.end),
    {
      message: "ساعت پایان باید بعد از ساعت شروع باشد",
      path: ["end"],
    },
  );

export const workHoursSchema = z
  .record(workDaySchema)
  .refine((value) => WORK_DAYS.every((day) => Boolean(value[day.key])), {
    message: "ساعت کاری همه روزها باید مشخص شود",
  });

export const settingsSchema = z.object({
  campName: z
    .string()
    .trim()
    .min(2, "نام کمپ الزامی است")
    .max(120, "نام کمپ بیش از حد طولانی است"),
  timezone: z
    .string()
    .refine(
      (v) => {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: v });
          return true;
        } catch {
          return false;
        }
      },
      { message: "منطقه زمانی نامعتبر است" },
    )
    .refine(
      (v) =>
        (TIMEZONE_OPTIONS as readonly string[]).includes(v) ||
        /^[A-Za-z_]+\/[A-Za-z_]+$/.test(v),
      { message: "منطقه زمانی نامعتبر است" },
    ),
  grades: z
    .array(z.string().trim().min(1).max(40))
    .min(1, "حداقل یک پایه تحصیلی لازم است")
    .max(20),
  requireAttendanceApproval: z.boolean(),
  studentSessionDays: digitNumber(
    z
      .number({ invalid_type_error: "اعتبار ورود اعضا باید عدد باشد" })
      .int("اعتبار ورود اعضا باید عدد صحیح باشد")
      .min(1, "اعتبار ورود اعضا باید حداقل ۱ روز باشد")
      .max(90, "اعتبار ورود اعضا نباید بیشتر از ۹۰ روز باشد"),
  ),
  adminSessionHours: digitNumber(
    z
      .number({ invalid_type_error: "اعتبار ورود مدیر باید عدد باشد" })
      .int("اعتبار ورود مدیر باید عدد صحیح باشد")
      .min(1, "اعتبار ورود مدیر باید حداقل ۱ ساعت باشد")
      .max(720, "اعتبار ورود مدیر نباید بیشتر از ۷۲۰ ساعت باشد"),
  ),
  workHours: workHoursSchema,
  disabledSeatHalls: z
    .array(z.enum(["hall1", "hall2", "hall3", "olympiad"]))
    .max(4)
    .default([]),
  showPublicAttendance: z.boolean().default(true),
  showPublicSeats: z.boolean().default(true),
  orgName: z
    .string()
    .trim()
    .min(1, "نام سازمان الزامی است")
    .max(120, "نام سازمان بیش از حد طولانی است"),
  orgLogo: z.string().max(2_000_000).nullable(),
  paymentCardNumber: z.preprocess(
    (value) =>
      typeof value === "string" ? normalizeCardNumber(value) : "",
    z
      .string()
      .refine(
        (value) => value === "" || isCardNumber(value),
        "شماره کارت معتبر نیست",
      ),
  ),
  paymentCardHolder: z
    .string()
    .trim()
    .max(120, "نام صاحب حساب بیش از حد طولانی است")
    .default(""),
  paymentSheba: z.preprocess(
    (value) => (typeof value === "string" ? normalizeSheba(value) : ""),
    z
      .string()
      .refine(
        (value) => value === "" || isSheba(value),
        "شماره شبا معتبر نیست",
      ),
  ),
});

export const campIntroBoxSchema = z.object({
  id: z.string().trim().min(1, "شناسه باکس معتبر نیست").max(64),
  title: z
    .string()
    .trim()
    .min(1, "عنوان باکس الزامی است")
    .max(100, "عنوان باکس بیش از حد طولانی است"),
  description: z
    .string()
    .trim()
    .min(1, "توضیحات باکس الزامی است")
    .max(600, "توضیحات باکس بیش از حد طولانی است"),
});

export const campGalleryImageSchema = z.object({
  id: z.string().trim().min(1, "شناسه تصویر معتبر نیست").max(64),
  src: z
    .string()
    .max(CAMP_GALLERY_MAX_DATA_URL, "حجم تصویر بیش از حد مجاز است")
    .regex(
      /^data:image\/(png|jpeg|webp);base64,/,
      "فرمت تصویر باید PNG، JPEG یا WebP باشد",
    ),
  caption: z
    .string()
    .trim()
    .max(300, "متن زیر تصویر بیش از حد طولانی است")
    .default(""),
});

export const campIntroSchema = z.object({
  boxes: z
    .array(campIntroBoxSchema)
    .max(CAMP_INTRO_MAX_BOXES, `حداکثر ${CAMP_INTRO_MAX_BOXES} باکس مجاز است`),
  gallery: z
    .array(campGalleryImageSchema)
    .max(
      CAMP_GALLERY_MAX_IMAGES,
      `حداکثر ${CAMP_GALLERY_MAX_IMAGES} تصویر مجاز است`,
    ),
});

const adminUsernameField = z.preprocess(
  (value) =>
    typeof value === "string"
      ? toAsciiDigits(value).trim().toLowerCase()
      : value,
  z
    .string({ required_error: "نام کاربری الزامی است" })
    .min(3, "نام کاربری باید حداقل ۳ کاراکتر باشد")
    .max(40, "نام کاربری بیش از حد طولانی است")
    .regex(
      /^[A-Za-z0-9._-]+$/,
      "نام کاربری فقط می‌تواند شامل حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط باشد",
    ),
);

const adminDisplayNameField = persianText("نام نمایشی", 60);

const adminPasswordField = z
  .string({ required_error: "رمز عبور الزامی است" })
  .min(8, "رمز عبور باید حداقل ۸ کاراکتر باشد")
  .max(128, "رمز عبور بیش از حد طولانی است");

const adminRolesField = z
  .array(z.string().trim().min(1).max(40, "نام نقش بیش از حد طولانی است"))
  .max(12, "حداکثر ۱۲ نقش برای هر مدیر مجاز است")
  .optional();

export const adminCreateSchema = z
  .object({
    username: adminUsernameField,
    displayName: adminDisplayNameField,
    password: adminPasswordField,
    confirmPassword: z.string().min(1, "تکرار رمز عبور الزامی است"),
    roles: adminRolesField,
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "رمز عبور و تکرار آن یکسان نیستند",
    path: ["confirmPassword"],
  });

export const adminUpdateSchema = z
  .object({
    adminId: z.string().min(1, "مدیر مشخص نشده است"),
    username: adminUsernameField,
    displayName: adminDisplayNameField,
    password: z.string().max(128, "رمز عبور بیش از حد طولانی است").optional(),
    confirmPassword: z
      .string()
      .max(128, "رمز عبور بیش از حد طولانی است")
      .optional(),
    roles: adminRolesField,
  })
  .superRefine((data, ctx) => {
    if (!data.password) return;
    if (data.password.length < 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "رمز عبور باید حداقل ۸ کاراکتر باشد",
        path: ["password"],
      });
    }
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "رمز عبور و تکرار آن یکسان نیستند",
        path: ["confirmPassword"],
      });
    }
  });

export const adminRoleCreateSchema = z.object({
  name: z
    .string({ required_error: "نام نقش الزامی است" })
    .trim()
    .min(2, "نام نقش باید حداقل ۲ حرف باشد")
    .max(30, "نام نقش بیش از حد طولانی است")
    .refine((value) => !/[,،]/.test(value), "نام نقش نباید شامل ویرگول باشد"),
});

/** Developer-only issue report filed from the account menu. */
export const technicalReportCreateSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(3, "موضوع گزارش حداقل ۳ کاراکتر باشد")
    .max(120, "موضوع گزارش بیش از حد طولانی است"),
  body: z
    .string()
    .trim()
    .min(5, "شرح مشکل حداقل ۵ کاراکتر باشد")
    .max(2000, "شرح مشکل بیش از حد طولانی است"),
});

export const technicalReportReplySchema = z.object({
  reportId: z.string().min(1, "گزارش مشخص نشده است."),
  body: z
    .string()
    .trim()
    .min(1, "متن پاسخ الزامی است.")
    .max(2000, "متن پاسخ بیش از حد طولانی است"),
});

export const technicalReportStatusSchema = z.object({
  reportId: z.string().min(1, "گزارش مشخص نشده است."),
  status: z.enum(["open", "waiting", "done"]),
});

export const supportTicketCreateSchema = z.object({
  category: z
    .enum(SUPPORT_TICKET_CATEGORIES)
    .default(DEFAULT_SUPPORT_TICKET_CATEGORY),
  subject: z
    .string()
    .trim()
    .min(3, "موضوع تیکت حداقل ۳ کاراکتر باشد")
    .max(120, "موضوع تیکت بیش از حد طولانی است"),
  body: z
    .string()
    .trim()
    .min(5, "متن پیام حداقل ۵ کاراکتر باشد")
    .max(2000, "متن پیام بیش از حد طولانی است"),
});

/** Admin-created ticket on behalf of a member. */
export const adminTicketCreateSchema = supportTicketCreateSchema.extend({
  studentId: z.string().min(1, "عضو را انتخاب کنید."),
});

export const supportAttachmentSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "نام فایل مشخص نیست.")
    .max(255, "نام فایل بیش از حد طولانی است."),
  mime: z.string().trim().max(120).default("application/octet-stream"),
  data: z
    .string()
    .min(1, "فایل معتبر نیست.")
    .max(
      Math.ceil(MAX_SUPPORT_ATTACHMENT_BYTES / 3) * 4 + 64,
      "حجم فایل نباید بیشتر از ۵ مگابایت باشد.",
    )
    .regex(/^[A-Za-z0-9+/=\s]+$/, "فایل معتبر نیست."),
});

export const supportTicketReplySchema = z
  .object({
    ticketId: z.string().min(1),
    body: z
      .string()
      .trim()
      .max(2000, "متن پیام بیش از حد طولانی است")
      .default(""),
    attachments: z
      .array(supportAttachmentSchema)
      .max(
        MAX_SUPPORT_ATTACHMENTS,
        `حداکثر ${MAX_SUPPORT_ATTACHMENTS} فایل در هر پیام مجاز است.`,
      )
      .optional()
      .default([]),
  })
  .refine((data) => data.body.length > 0 || data.attachments.length > 0, {
    message: "متن پیام یا فایل پیوست الزامی است.",
    path: ["body"],
  });

export const supportTicketStatusSchema = z.object({
  ticketId: z.string().min(1),
  status: z.enum(["open", "waiting", "done"]),
});
