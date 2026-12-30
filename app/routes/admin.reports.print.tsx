import type { Route } from "./+types/admin.reports.print";
import { requireAdmin, getParam } from "~/.server/guards";
import {
  getAbsentees,
  getAttendanceRange,
  getDailyReport,
  getHourlyDensity,
  getPaymentsRange,
  getStudentSummaries,
  getWeeklyAttendanceGrid,
  getWeeklyTrend,
  type WeeklyAttendanceGrid,
} from "~/.server/services/reports";
import { getSettings } from "~/.server/services/settings";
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
import { toPersianDigits } from "~/shared/persian";
import {
  WEEKLY_CELL_KEYS,
  WEEKLY_CELL_LABELS,
  WEEKLY_PRIMARY_CELL_KEYS,
  WEEKLY_PRIMARY_CELL_LABELS,
  weeklyGridHasSecondSession,
} from "~/shared/weekly-attendance";
import {
  formatHours,
  formatMinutes,
  formatPhone,
  formatToman,
} from "~/lib/format";
import { BackButton, PageHeader } from "~/components/ui";
import { Icon } from "~/components/icons";
import { AutoPrint } from "~/components/auto-print";
import {
  HourlyDensityBars,
  WeeklyTrendBars,
} from "~/components/report-charts";

type Tab =
  | "daily"
  | "weekly"
  | "charts"
  | "absentees"
  | "summary"
  | "detail"
  | "payments";

const TABS: Tab[] = [
  "daily",
  "weekly",
  "charts",
  "absentees",
  "summary",
  "detail",
  "payments",
];

const TAB_TITLES: Record<Tab, string> = {
  daily: "گزارش روزانه حضور",
  weekly: "ثبت حضور و غیاب هفتگی",
  charts: "نمودارهای حضور",
  absentees: "گزارش غایبان",
  summary: "خلاصه حضور اعضا",
  detail: "ریز رکوردهای حضور",
  payments: "گزارش پرداخت‌ها",
};

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const url = new URL(request.url);
  const settings = await getSettings();
  const today = todayLocalDate(settings.timezone);

  const tabRaw = getParam(url, "tab", "daily");
  const tab: Tab = TABS.includes(tabRaw as Tab) ? (tabRaw as Tab) : "daily";

  const dateRaw = getParam(url, "date", today);
  const date = isDateString(dateRaw) ? dateRaw : today;
  const { from, to } =
    tab === "weekly"
      ? resolveWeeklyReportRange(url.searchParams, today)
      : resolveReportRange(url.searchParams, today);
  const studentId = getParam(url, "studentId");

  const [
    daily,
    absentees,
    summaries,
    detail,
    payments,
    hourly,
    weekly,
    weeklyGrid,
  ] = await Promise.all([
    tab === "daily" ? getDailyReport(date) : Promise.resolve([]),
    tab === "absentees" ? getAbsentees(date) : Promise.resolve([]),
    tab === "summary" ? getStudentSummaries(from, to) : Promise.resolve([]),
    tab === "detail"
      ? getAttendanceRange(from, to, studentId || undefined)
      : Promise.resolve([]),
    tab === "payments" ? getPaymentsRange(from, to) : Promise.resolve([]),
    tab === "charts"
      ? getHourlyDensity(date, settings.timezone)
      : Promise.resolve([]),
    tab === "charts"
      ? getWeeklyTrend(date, 8)
      : Promise.resolve([]),
    tab === "weekly"
      ? getWeeklyAttendanceGrid(from, to)
      : Promise.resolve<WeeklyAttendanceGrid>({
          from,
          to,
          dates: [],
          rows: [],
        }),
  ]);

  return {
    tab,
    date,
    today,
    from,
    to,
    timeZone: settings.timezone,
    campName: settings.campName,
    daily,
    absentees,
    summaries,
    detail,
    payments,
    hourly,
    weekly,
    weeklyGrid,
  };
}

export function meta({ data }: Route.MetaArgs) {
  const title = data ? TAB_TITLES[data.tab] : "چاپ گزارش";
  return [{ title: `${title} | سرو` }];
}

export default function AdminReportsPrint({
  loaderData,
}: Route.ComponentProps) {
  const {
    tab,
    date,
    today,
    from,
    to,
    timeZone,
    campName,
    daily,
    absentees,
    summaries,
    detail,
    payments,
    hourly,
    weekly,
    weeklyGrid,
  } = loaderData;

  const time = (iso: string | null | undefined) =>
    iso ? toPersianDigits(localTimeString(iso, timeZone)) : "";

  const dailyTotals = {
    present: daily.filter((row) => row.state.entry1).length,
    complete: daily.filter((row) => row.state.completed).length,
    minutes: daily.reduce((sum, row) => sum + row.minutes, 0),
    open: daily.reduce((sum, row) => sum + row.openSessions, 0),
  };
  const summaryTotals = {
    activeMembers: summaries.filter((row) => row.sessions > 0).length,
    days: summaries.reduce((sum, row) => sum + row.days, 0),
    sessions: summaries.reduce((sum, row) => sum + row.sessions, 0),
    minutes: summaries.reduce((sum, row) => sum + row.minutes, 0),
  };
  const paymentTotal = payments.reduce((sum, row) => sum + row.amount, 0);

  const usesRange =
    tab === "weekly" ||
    tab === "summary" ||
    tab === "detail" ||
    tab === "payments";
  const periodLabel = usesRange
    ? `بازه گزارش: ${formatJalali(from, "numeric")} تا ${formatJalali(to, "numeric")}`
    : `تاریخ گزارش: ${formatJalali(date, "weekday")}`;

  const landscape = tab === "weekly";
  const hasSecondSession =
    tab === "weekly" && weeklyGridHasSecondSession(weeklyGrid.rows);
  const weeklyCellKeys = hasSecondSession
    ? WEEKLY_CELL_KEYS
    : WEEKLY_PRIMARY_CELL_KEYS;
  const weeklyCellLabels = hasSecondSession
    ? WEEKLY_CELL_LABELS
    : WEEKLY_PRIMARY_CELL_LABELS;

  return (
    <div className="report-print-root" data-tab={tab}>
      <style>{`@media print { @page { size: A4 ${landscape ? "landscape" : "portrait"}; margin: 12mm; } }`}</style>
      <AutoPrint />

      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <BackButton fallback="/admin/reports" label="بازگشت به گزارش‌ها" />
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-700 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-brand-800"
        >
          <Icon name="printer" className="h-4 w-4" />
          چاپ / ذخیره به عنوان PDF
        </button>
      </div>

      <div className="no-print">
        <PageHeader
          title={`چاپ ${TAB_TITLES[tab]}`}
          description={
            landscape
              ? "این صفحه برای چاپ افقی روی کاغذ A4 و ذخیره به عنوان PDF آماده شده است. در پنجره چاپ مرورگر گزینه «ذخیره به عنوان PDF» را انتخاب کنید."
              : "این صفحه برای چاپ روی کاغذ A4 و ذخیره به عنوان PDF آماده شده است. در پنجره چاپ مرورگر گزینه «ذخیره به عنوان PDF» را انتخاب کنید."
          }
        />
      </div>

      <article className="report-print-sheet" aria-label={TAB_TITLES[tab]}>
        <header className="report-print-head">
          <div>
            <p className="report-print-camp">{campName}</p>
            <h2>{TAB_TITLES[tab]}</h2>
          </div>
          <div className="report-print-meta">
            <p>{periodLabel}</p>
            <p>
              تاریخ تهیه: {formatJalali(today, "weekday")}
            </p>
          </div>
        </header>

        {tab === "daily" ? (
          <>
            <div className="report-print-kpis">
              <div className="report-print-kpi">
                <span>حاضر</span>
                <strong>{toPersianDigits(dailyTotals.present)}</strong>
              </div>
              <div className="report-print-kpi">
                <span>تکمیل‌شده</span>
                <strong>{toPersianDigits(dailyTotals.complete)}</strong>
              </div>
              <div className="report-print-kpi">
                <span>مجموع حضور</span>
                <strong>{formatMinutes(dailyTotals.minutes)}</strong>
              </div>
              <div className="report-print-kpi">
                <span>بدون خروج</span>
                <strong>{toPersianDigits(dailyTotals.open)}</strong>
              </div>
            </div>

            <section className="report-print-section">
              <h3>فهرست حضور روز</h3>
              {daily.length === 0 ? (
                <p className="report-print-empty">
                  برای این روز داده‌ای ثبت نشده است.
                </p>
              ) : (
                <table className="report-print-table">
                  <thead>
                    <tr>
                      <th className="center">ردیف</th>
                      <th>عضو</th>
                      <th className="center">صندلی</th>
                      <th>پایه</th>
                      <th className="center">ورود اول</th>
                      <th className="center">خروج اول</th>
                      <th className="center">ورود دوم</th>
                      <th className="center">خروج دوم</th>
                      <th className="center">مدت</th>
                      <th>وضعیت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {daily.map((row, index) => (
                      <tr key={row.studentId}>
                        <td className="center">{toPersianDigits(index + 1)}</td>
                        <td>
                          {row.firstName} {row.lastName}
                        </td>
                        <td className="center">
                          {toPersianDigits(row.seatNo)}
                        </td>
                        <td>{row.grade ?? "—"}</td>
                        <td className="center">{time(row.state.entry1)}</td>
                        <td className="center">{time(row.state.exit1)}</td>
                        <td className="center">{time(row.state.entry2)}</td>
                        <td className="center">{time(row.state.exit2)}</td>
                        <td className="center">{formatMinutes(row.minutes)}</td>
                        <td>
                          {row.state.pendingAction
                            ? "در انتظار تایید"
                            : row.state.entry1
                              ? row.state.completed
                                ? "تکمیل‌شده"
                                : "ناقص"
                              : "ثبت‌نشده"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        ) : null}

        {tab === "weekly" ? (
          <section className="report-print-section">
            <h3>ثبت حضور و غیاب هفتگی</h3>
            {weeklyGrid.rows.length === 0 ? (
              <p className="report-print-empty">
                عضوی برای نمایش در این بازه پیدا نشد.
              </p>
            ) : (
              <table className="report-print-table report-print-weekly">
                <colgroup>
                  <col style={{ width: "9mm" }} />
                  <col style={{ width: "32mm" }} />
                  <col style={{ width: "14mm" }} />
                  {weeklyGrid.dates.flatMap((date) =>
                    weeklyCellKeys.map((key) => (
                      <col key={`${date}-${key}`} />
                    )),
                  )}
                </colgroup>
                <thead>
                  <tr>
                    <th rowSpan={2} className="center">
                      ردیف
                    </th>
                    <th rowSpan={2} className="report-print-weekly-member-head">
                      نام و نام خانوادگی
                    </th>
                    <th rowSpan={2} className="center">
                      صندلی
                    </th>
                    {weeklyGrid.dates.map((date) => (
                      <th
                        key={date}
                        colSpan={weeklyCellKeys.length}
                        className="center"
                        style={{ whiteSpace: "nowrap" }}
                      >
                        {`${PERSIAN_WEEKDAYS[persianWeekdayIndex(date)]} | ${formatJalali(date, "numeric")}`}
                      </th>
                    ))}
                  </tr>
                  <tr>
                    {weeklyGrid.dates.flatMap((date) =>
                      weeklyCellLabels.map((label) => (
                        <th key={`${date}-${label}`} className="center">
                          {label}
                        </th>
                      )),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {weeklyGrid.rows.map((row, index) => (
                    <tr key={row.studentId}>
                      <td className="center">
                        {toPersianDigits(index + 1)}
                      </td>
                      <td
                        className="report-print-weekly-member"
                        title={`${row.firstName} ${row.lastName}`}
                      >
                        {row.firstName} {row.lastName}
                      </td>
                      <td className="center">
                        {toPersianDigits(row.seatNo)}
                      </td>
                      {weeklyGrid.dates.flatMap((date) => {
                        const day = row.days[date];
                        return weeklyCellKeys.map((key) => (
                          <td
                            key={`${row.studentId}-${date}-${key}`}
                            className="center"
                          >
                            {day?.[key] ? time(day[key]) : ""}
                          </td>
                        ));
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        ) : null}

        {tab === "charts" ? (
          <>
            <section className="report-print-section">
              <h3>تراکم حضور ساعتی</h3>
              <HourlyDensityBars buckets={hourly} printMode />
            </section>

            <section className="report-print-section">
              <h3>روند هفتگی حضور</h3>
              <WeeklyTrendBars points={weekly} printMode />
            </section>
          </>
        ) : null}

        {tab === "absentees" ? (
          <section className="report-print-section">
            <h3>
              غایبان ({toPersianDigits(absentees.length)} عضو)
            </h3>
            {absentees.length === 0 ? (
              <p className="report-print-empty">
                همهٔ اعضای فعال در این روز ورودی ثبت کرده‌اند.
              </p>
            ) : (
              <table className="report-print-table">
                <thead>
                  <tr>
                    <th className="center">ردیف</th>
                    <th>عضو</th>
                    <th className="center">صندلی</th>
                    <th>پایه</th>
                    <th>مدرسه</th>
                    <th>تماس</th>
                  </tr>
                </thead>
                <tbody>
                  {absentees.map((row, index) => (
                    <tr key={row.studentId}>
                      <td className="center">{toPersianDigits(index + 1)}</td>
                      <td>
                        {row.firstName} {row.lastName}
                      </td>
                      <td className="center">{toPersianDigits(row.seatNo)}</td>
                      <td>{row.grade ?? "—"}</td>
                      <td>{row.school ?? "—"}</td>
                      <td>{row.phone ? formatPhone(row.phone) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        ) : null}

        {tab === "summary" ? (
          <>
            <div className="report-print-kpis">
              <div className="report-print-kpi">
                <span>اعضای دارای حضور</span>
                <strong>{toPersianDigits(summaryTotals.activeMembers)}</strong>
              </div>
              <div className="report-print-kpi">
                <span>روزهای حضور</span>
                <strong>{toPersianDigits(summaryTotals.days)}</strong>
              </div>
              <div className="report-print-kpi">
                <span>رکوردها</span>
                <strong>{toPersianDigits(summaryTotals.sessions)}</strong>
              </div>
              <div className="report-print-kpi">
                <span>مجموع ساعات</span>
                <strong>{formatHours(summaryTotals.minutes)}</strong>
              </div>
            </div>
            <section className="report-print-section">
              <h3>خلاصه حضور اعضا</h3>
              {summaries.length === 0 ? (
                <p className="report-print-empty">داده‌ای در این بازه نیست.</p>
              ) : (
                <table className="report-print-table">
                  <thead>
                    <tr>
                      <th className="center">ردیف</th>
                      <th>عضو</th>
                      <th className="center">صندلی</th>
                      <th className="center">روزهای حضور</th>
                      <th className="center">رکوردها</th>
                      <th className="center">مجموع ساعت</th>
                      <th className="center">بدون خروج</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaries.map((row, index) => (
                      <tr key={row.studentId}>
                        <td className="center">{toPersianDigits(index + 1)}</td>
                        <td>
                          {row.firstName} {row.lastName}
                        </td>
                        <td className="center">{toPersianDigits(row.seatNo)}</td>
                        <td className="center">{toPersianDigits(row.days)}</td>
                        <td className="center">
                          {toPersianDigits(row.sessions)}
                        </td>
                        <td className="center">{formatMinutes(row.minutes)}</td>
                        <td className="center">
                          {row.openSessions > 0
                            ? toPersianDigits(row.openSessions)
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        ) : null}

        {tab === "detail" ? (
          <section className="report-print-section">
            <h3>ریز رکوردهای حضور ({toPersianDigits(detail.length)} رکورد)</h3>
            {detail.length === 0 ? (
              <p className="report-print-empty">رکوردی در این بازه نیست.</p>
            ) : (
              <table className="report-print-table">
                <thead>
                  <tr>
                    <th className="center">ردیف</th>
                    <th>تاریخ</th>
                    <th>عضو</th>
                    <th className="center">صندلی</th>
                    <th className="center">ورود</th>
                    <th className="center">خروج</th>
                    <th className="center">مدت</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.map((row, index) => (
                    <tr key={row.id}>
                      <td className="center">{toPersianDigits(index + 1)}</td>
                      <td>{formatJalali(row.localDate, "weekday")}</td>
                      <td>
                        {row.firstName} {row.lastName}
                      </td>
                      <td className="center">{toPersianDigits(row.seatNo)}</td>
                      <td className="center">{time(row.entryAt)}</td>
                      <td className="center">{time(row.exitAt)}</td>
                      <td className="center">{formatMinutes(row.minutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        ) : null}

        {tab === "payments" ? (
          <section className="report-print-section">
            <h3>گزارش پرداخت‌ها</h3>
            {payments.length === 0 ? (
              <p className="report-print-empty">پرداختی در این بازه نیست.</p>
            ) : (
              <table className="report-print-table">
                <thead>
                  <tr>
                    <th className="center">ردیف</th>
                    <th>تاریخ</th>
                    <th>عضو</th>
                    <th className="center">صندلی</th>
                    <th className="center">مبلغ</th>
                    <th>توضیحات</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((row, index) => (
                    <tr key={row.id}>
                      <td className="center">{toPersianDigits(index + 1)}</td>
                      <td>{formatJalali(row.paidOn)}</td>
                      <td>
                        {row.firstName} {row.lastName}
                      </td>
                      <td className="center">{toPersianDigits(row.seatNo)}</td>
                      <td className="center">{formatToman(row.amount)}</td>
                      <td>{row.note ?? "—"}</td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={4}>مجموع</td>
                    <td className="center">{formatToman(paymentTotal)}</td>
                    <td />
                  </tr>
                </tbody>
              </table>
            )}
          </section>
        ) : null}
      </article>
    </div>
  );
}
