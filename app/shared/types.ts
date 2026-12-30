import type { HallId } from "./seat-layout";
import type { CampGalleryImage, CampIntroBox } from "./camp-intro";

export type PunchAction = "entry1" | "exit1" | "entry2" | "exit2";

/** Approval state of a single punch (entry or exit). */
export type ApprovalStatus = "approved" | "pending";

export type AttendanceState = {
  entry1: string | null;
  exit1: string | null;
  entry2: string | null;
  exit2: string | null;
  /** Null when that punch does not exist yet. */
  entry1Status: ApprovalStatus | null;
  exit1Status: ApprovalStatus | null;
  entry2Status: ApprovalStatus | null;
  exit2Status: ApprovalStatus | null;
  nextAction: PunchAction | null;
  pendingAction: PunchAction | null;
  completed: boolean;
};

export type PublicAttendanceRow = {
  ref: string;
  firstName: string;
  lastName: string;
  seatNo: number;
  sortKey: string;
  entry1Status?: ApprovalStatus | null;
  exit1Status?: ApprovalStatus | null;
  entry2Status?: ApprovalStatus | null;
  exit2Status?: ApprovalStatus | null;
  entry1: string | null;
  exit1: string | null;
  entry2: string | null;
  exit2: string | null;
};

export type WorkHoursDay = {
  enabled: boolean;
  start: string;
  end: string;
};

export type WorkHours = Record<string, WorkHoursDay>;

export type AppSettings = {
  campName: string;
  timezone: string;
  grades: string[];
  requireAttendanceApproval: boolean;
  studentSessionDays: number;
  adminSessionHours: number;
  workHours: WorkHours;
  /** Halls whose seats members cannot pick right now (visible but locked). */
  disabledSeatHalls: HallId[];
  /** Whether the home page shows today's attendance list / the seat layout. */
  showPublicAttendance: boolean;
  showPublicSeats: boolean;
  /** Issuing organisation printed in the membership card's left corner. */
  orgName: string;
  /** Uploaded organisation logo (data URL) for the membership card. */
  orgLogo: string | null;
  /** Editable boxes in the home page's camp introduction section. */
  campIntroBoxes: CampIntroBox[];
  /** Editable slider images (16:9) for the camp introduction section. */
  campGallery: CampGalleryImage[];
  /** Destination card for card-to-card renewals (16 digits, empty if unset). */
  paymentCardNumber: string;
  /** Account-holder name shown on the renewal card-to-card panel. */
  paymentCardHolder: string;
  /** Sheba (IBAN) printed under the card number (IR + 24 digits, empty if unset). */
  paymentSheba: string;
};

export type StudentSessionUser = {
  role: "student";
  sessionId: string;
  studentId: string;
  username: string;
  firstName: string;
  lastName: string;
  nationalId: string;
  /** 0 means the member has no approved seat yet. */
  seatNo: number;
  isDefaultPassword: boolean;
  membershipStart: string | null;
  membershipEnd: string | null;
  cardToken: string | null;
};

export type AdminSessionUser = {
  role: "admin";
  sessionId: string;
  adminId: string;
  username: string;
  displayName: string;
  adminRole: string;
  /** Every role assigned to the administrator (multi-role aware). */
  adminRoles: string[];
  isPrimary: boolean;
  isDeveloper: boolean;
};

export type SessionUser = StudentSessionUser | AdminSessionUser;

export type MessageAudience = "all" | "members" | "users";
export type MessageLabel = "urgent" | "important" | "normal";

export type AdminMessage = {
  id: string;
  body: string;
  label: MessageLabel;
  audience: MessageAudience;
  userIds: string[];
  isActive: boolean;
  createdAt: string;
  createdBy: string | null;
};

export type ActionResult<T = unknown> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export type LiveServerMessage =
  | {
      type: "snapshot";
      date: string;
      timeZone: string;
      rows: PublicAttendanceRow[];
    }
  | { type: "upsert"; date: string; row: PublicAttendanceRow }
  | { type: "remove"; date: string; ref: string }
  | { type: "reset"; date: string; timeZone: string }
  | { type: "pong" };

export type LiveClientMessage = { type: "ping" } | { type: "resync" };

export type LiveEvent =
  | { kind: "upsert"; date: string; row: PublicAttendanceRow }
  | { kind: "remove"; date: string; ref: string };

export type StudentListItem = {
  id: string;
  nationalId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  grade: string | null;
  school: string | null;
  seatNo: number;
  isActive: boolean;
  createdAt: string;
  lastPayment: { amount: number; paidOn: string } | null;
};

export type AttendanceHistoryRow = {
  id: string;
  localDate: string;
  slot: number;
  entryAt: string;
  exitAt: string | null;
  entrySource: string;
  exitSource: string | null;
  entryStatus: ApprovalStatus;
  exitStatus: ApprovalStatus | null;
  minutes: number | null;
};

export type PendingPunch = {
  id: string;
  studentId: string;
  localDate: string;
  action: PunchAction;
  at: string;
  firstName: string;
  lastName: string;
  seatNo: number;
  requestedAt: string;
};

export type AdminAttendanceRow = AttendanceHistoryRow & {
  studentId: string;
  firstName: string;
  lastName: string;
  seatNo: number;
};
export type PaymentListItem = {
  id: string;
  studentId: string;
  firstName: string;
  lastName: string;
  seatNo: number;
  amount: number;
  paidOn: string;
  note: string | null;
  createdAt: string;
};

export type AdminListItem = {
  id: string;
  username: string;
  displayName: string;
  role: string;
  roles: string[];
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
};

export type StudentSummaryRow = {
  studentId: string;
  firstName: string;
  lastName: string;
  seatNo: number;
  days: number;
  sessions: number;
  minutes: number;
  openSessions: number;
};

export type DashboardStats = {
  totalStudents: number;
  activeStudents: number;
  inactiveStudents: number;
  todayEntries: number;
  present: number;
  incomplete: number;
  complete: number;
  absent: number;
};

export type RegistrationRequestKind = "new" | "renew";

export type RegistrationRequestStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "cancelled";

export type RegistrationRequestListItem = {
  id: string;
  studentId: string;
  firstName: string;
  lastName: string;
  nationalId: string;
  /** Seat requested in this application. */
  seatNo: number;
  /** Currently assigned seat, 0 when the member has none yet. */
  currentSeatNo: number;
  kind: RegistrationRequestKind;
  status: RegistrationRequestStatus;
  note: string | null;
  adminNote: string | null;
  hasReceipt: boolean;
  membershipStart: string | null;
  membershipEnd: string | null;
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
};

export type RegistrationRequestDetail = RegistrationRequestListItem & {
  phone: string | null;
  grade: string | null;
  school: string | null;
  receiptMime: string | null;
  receiptSize: number | null;
  receiptName: string | null;
  reviewedBy: string | null;
};

export type MembershipSnapshot = {
  /** 0 when no seat has been approved yet. */
  seatNo: number;
  start: string | null;
  end: string | null;
  cardToken: string | null;
};

/** open: awaiting an admin reply · waiting: awaiting the member · done: closed. */
export type SupportTicketStatus = "open" | "waiting" | "done";
export type SupportSenderRole = "student" | "admin";

export type SupportTicketAttachment = {
  id: string;
  name: string;
  mime: string;
  size: number;
};

export type SupportAttachmentUpload = {
  name: string;
  mime: string;
  data: string;
};

export type SupportTicketMessage = {
  id: string;
  senderRole: SupportSenderRole;
  senderName: string;
  body: string;
  createdAt: string;
  attachments: SupportTicketAttachment[];
};

export type SupportTicketStatusEvent = {
  id: string;
  type: "closed" | "reopened";
  createdAt: string;
};

export type SupportTicket = {
  id: string;
  /** Human-readable ticket code, e.g. "1001" (rendered as TK-۱۰۰۱). */
  code: string;
  studentId: string;
  studentName: string;
  seatNo: number;
  subject: string;
  category: string;
  status: SupportTicketStatus;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  studentReadAt: string | null;
  adminReadAt: string | null;
  messages: SupportTicketMessage[];
  statusEvents: SupportTicketStatusEvent[];
};

/** Developer-only issue reports filed from the account menu. */
export type TechnicalReportReporterRole = "student" | "admin";
export type TechnicalReportSenderRole = "reporter" | "developer";

export type TechnicalReportMessage = {
  id: string;
  senderRole: TechnicalReportSenderRole;
  senderName: string;
  body: string;
  createdAt: string;
};

export type TechnicalReport = {
  id: string;
  /** Human-readable code, e.g. "1001" (rendered as TR-…). */
  code: string;
  reporterRole: TechnicalReportReporterRole;
  reporterId: string;
  reporterName: string;
  subject: string;
  status: SupportTicketStatus;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  reporterReadAt: string | null;
  developerReadAt: string | null;
  messages: TechnicalReportMessage[];
};

export type AppNotificationIcon =
  | "message"
  | "ticket"
  | "card"
  | "clock"
  | "check-circle"
  | "warning"
  | "info";

/** An entry in the header notification inbox. */
export type AppNotification = {
  /** Stable id; changing it (e.g. with the event timestamp) marks a new event unread. */
  id: string;
  title: string;
  description?: string;
  /** ISO timestamp. */
  date: string;
  href: string;
  icon: AppNotificationIcon;
};
