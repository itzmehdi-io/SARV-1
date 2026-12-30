import { requireApiAdmin } from "~/.server/guards";
import {
  getAbsentees,
  getAttendanceRange,
  getDailyReport,
  getPaymentsRange,
  getStudentSummaries,
  getWeeklyAttendanceGrid,
} from "~/.server/services/reports";
import { getSettings } from "~/.server/services/settings";
import { buildXlsx, xlsxHeaders, type SheetSpec } from "~/.server/export/xlsx";
import {
  formatJalali,
  isDateString,
  localTimeString,
  PERSIAN_WEEKDAYS,
  persianWeekdayIndex,
  resolveReportRange,
  resolveWeeklyReportRange,
  todayLocalDate,
} from "~/shared/date";
import {
  WEEKLY_CELL_KEYS,
  WEEKLY_CELL_LABELS,
  WEEKLY_PRIMARY_CELL_KEYS,
  WEEKLY_PRIMARY_CELL_LABELS,
  weeklyGridHasSecondSession,
} from "~/shared/weekly-attendance";

export async function loader({ request }: { request: Request }) {
  await requireApiAdmin(request);
  if (request.method !== "GET") {
    return Response.json({ ok: false, error: "متد نامعتبر است." }, { status: 405 });
  }

  const url = new URL(request.url);
  const tab = url.searchParams.get("tab") ?? "daily";
  const settings = await getSettings();
  const today = todayLocalDate(settings.timezone);

  const dateParam = url.searchParams.get("date");
  const date = isDateString(dateParam) ? dateParam : today;
  const { from, to } =
    tab === "weekly"
      ? resolveWeeklyReportRange(url.searchParams, today)
      : resolveReportRange(url.searchParams, today);

  const timeZone = settings.timezone;
  const stamp = (iso: string) => localTimeString(iso, timeZone);
  const preparedOn = formatJalali(today, "weekday");
  const rangeLabel = `بازه گزارش: ${formatJalali(from, "numeric")} تا ${formatJalali(to, "numeric")}`;
  const preparedLabel = `تاریخ تهیه: ${preparedOn}`;
  const subtitle = `${rangeLabel} — ${preparedLabel}`;

  let sheet: SheetSpec;
  let filename: string;

  if (tab === "summary") {
    const rows = await getStudentSummaries(from, to);
    sheet = {
      name: "خلاصه اعضا",
      title: "گزارش خلاصه حضور اعضا",
      subtitle,
      columns: [
        { header: "ردیف", width: 8 },
        { header: "نام", width: 18 },
        { header: "نام خانوادگی", width: 20 },
        { header: "شماره صندلی", width: 12 },
        { header: "روزهای حضور", width: 12 },
        { header: "تعداد رکورد", width: 12 },
        { header: "مجموع دقیقه", width: 12 },
        { header: "مجموع ساعت", width: 12 },
        { header: "رکورد بدون خروج", width: 14 },
      ],
      rows: rows.map((row, index) => [
        index + 1,
        row.firstName,
        row.lastName,
        row.seatNo,
        row.days,
        row.sessions,
        row.minutes,
        Number((row.minutes / 60).toFixed(2)),
        row.openSessions,
      ]),
    };
    filename = `attendance-summary-${from}_${to}.xlsx`;
  } else if (tab === "detail") {
    const studentId = url.searchParams.get("studentId") ?? "";
    const rows = await getAttendanceRange(from, to, studentId || undefined);
    sheet = {
      name: "ریز حضور",
      title: "گزارش ریز رکوردهای حضور",
      subtitle,
      columns: [
        { header: "تاریخ", width: 14 },
        { header: "تاریخ شمسی", width: 24 },
        { header: "نام", width: 18 },
        { header: "نام خانوادگی", width: 20 },
        { header: "شماره صندلی", width: 12 },
        { header: "ورود", width: 10 },
        { header: "خروج", width: 10 },
        { header: "مدت (دقیقه)", width: 12 },
      ],
      rows: rows.map((row) => [
        row.localDate,
        formatJalali(row.localDate, "weekday"),
        row.firstName,
        row.lastName,
        row.seatNo,
        stamp(row.entryAt),
        row.exitAt ? stamp(row.exitAt) : "",
        row.minutes ?? "",
      ]),
    };
    filename = `attendance-detail-${from}_${to}.xlsx`;
  } else if (tab === "payments") {
    const rows = await getPaymentsRange(from, to);
    const total = rows.reduce((sum, row) => sum + row.amount, 0);
    sheet = {
      name: "پرداخت‌ها",
      title: "گزارش پرداخت‌ها",
      subtitle,
      columns: [
        { header: "تاریخ", width: 14 },
        { header: "تاریخ شمسی", width: 24 },
        { header: "نام", width: 18 },
        { header: "نام خانوادگی", width: 20 },
        { header: "شماره صندلی", width: 12 },
        { header: "مبلغ (تومان)", width: 16 },
        { header: "توضیحات", width: 30 },
      ],
      rows: [
        ...rows.map((row) => [
          row.paidOn,
          formatJalali(row.paidOn, "weekday"),
          row.firstName,
          row.lastName,
          row.seatNo,
          row.amount,
          row.note ?? "",
        ]),
        [],
        ["", "", "", "", "مجموع", total, ""],
      ],
    };
    filename = `payments-${from}_${to}.xlsx`;
  } else if (tab === "weekly") {
    const grid = await getWeeklyAttendanceGrid(from, to);
    const hasSecondSession = weeklyGridHasSecondSession(grid.rows);
    const weeklyCellKeys = hasSecondSession
      ? WEEKLY_CELL_KEYS
      : WEEKLY_PRIMARY_CELL_KEYS;
    const weeklyCellLabels = hasSecondSession
      ? WEEKLY_CELL_LABELS
      : WEEKLY_PRIMARY_CELL_LABELS;
    const dayHeader = (date: string) =>
      `${PERSIAN_WEEKDAYS[persianWeekdayIndex(date)]} | ${formatJalali(date, "numeric")}`;
    sheet = {
      name: "حضور هفتگی",
      title: "ثبت حضور و غیاب هفتگی",
      subtitle,
      columns: [
        { header: "ردیف", width: 8 },
        { header: "نام", width: 18 },
        { header: "نام خانوادگی", width: 20 },
        { header: "شماره صندلی", width: 12 },
        ...grid.dates.flatMap((date) =>
          weeklyCellLabels.map((label) => ({
            header: `${dayHeader(date)} - ${label}`,
            width: 14,
          })),
        ),
      ],
      rows: grid.rows.map((row, index) => [
        index + 1,
        row.firstName,
        row.lastName,
        row.seatNo,
        ...grid.dates.flatMap((date) => {
          const day = row.days[date];
          return weeklyCellKeys.map((key) => (day?.[key] ? stamp(day[key]) : ""));
        }),
      ]),
    };
    filename = `attendance-weekly-${from}_${to}.xlsx`;
  } else if (tab === "absentees") {
    const rows = await getAbsentees(date);
    sheet = {
      name: "غایبان",
      title: "گزارش غایبان",
      subtitle: `تاریخ گزارش: ${formatJalali(date, "weekday")} — ${preparedLabel}`,
      columns: [
        { header: "ردیف", width: 8 },
        { header: "نام", width: 18 },
        { header: "نام خانوادگی", width: 20 },
        { header: "شماره صندلی", width: 12 },
        { header: "پایه", width: 12 },
        { header: "مدرسه", width: 24 },
        { header: "تلفن", width: 16 },
      ],
      rows: rows.map((row, index) => [
        index + 1,
        row.firstName,
        row.lastName,
        row.seatNo,
        row.grade ?? "",
        row.school ?? "",
        row.phone ?? "",
      ]),
    };
    filename = `attendance-absentees-${date}.xlsx`;
  } else {
    const rows = await getDailyReport(date);
    sheet = {
      name: "گزارش روزانه",
      title: "گزارش روزانه حضور",
      subtitle: `تاریخ گزارش: ${formatJalali(date, "weekday")} — ${preparedLabel}`,
      columns: [
        { header: "ردیف", width: 8 },
        { header: "نام", width: 18 },
        { header: "نام خانوادگی", width: 20 },
        { header: "شماره صندلی", width: 12 },
        { header: "پایه", width: 12 },
        { header: "مدرسه", width: 20 },
        { header: "ورود اول", width: 10 },
        { header: "خروج اول", width: 10 },
        { header: "ورود دوم", width: 10 },
        { header: "خروج دوم", width: 10 },
        { header: "مدت (دقیقه)", width: 12 },
        { header: "وضعیت", width: 12 },
      ],
      rows: rows.map((row, index) => [
        index + 1,
        row.firstName,
        row.lastName,
        row.seatNo,
        row.grade ?? "",
        row.school ?? "",
        row.state.entry1 ? stamp(row.state.entry1) : "",
        row.state.exit1 ? stamp(row.state.exit1) : "",
        row.state.entry2 ? stamp(row.state.entry2) : "",
        row.state.exit2 ? stamp(row.state.exit2) : "",
        row.minutes,
        row.state.pendingAction
          ? "در انتظار تایید"
          : row.state.entry1
            ? row.state.completed
              ? "تکمیل شده"
              : "ناقص"
            : "ثبت‌نشده",
      ]),
    };
    filename = `attendance-daily-${date}.xlsx`;
  }

  const bytes = buildXlsx([sheet]);
  return new Response(bytes.slice().buffer as ArrayBuffer, {
    headers: xlsxHeaders(filename),
  });
}
