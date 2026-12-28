import type { Route } from "./+types/me.history";
import { useEffect, useState } from "react";
import { Form, Link, useNavigation, useSearchParams } from "react-router";
import { requireActiveStudent, getIntParam } from "~/.server/guards";
import { getStudentHistory } from "~/.server/services/attendance";
import { getSettings } from "~/.server/services/settings";
import { formatClockFa, formatJalali, todayLocalDate } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  LinkButton,
  PageHeader,
  TableSkeleton,
  buttonClass,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import { JalaliDatePicker } from "~/components/jalali-date-picker";
import { formatMinutes } from "~/lib/format";

/** Only a real `YYYY-MM-DD` reaches the query; anything else is ignored. */
function readDate(params: URLSearchParams, key: string): string | undefined {
  const value = params.get(key)?.trim();
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireActiveStudent(request);
  const url = new URL(request.url);
  const page = getIntParam(url, "page", 1, 1, 100000);
  let from = readDate(url.searchParams, "from");
  let to = readDate(url.searchParams, "to");
  if (from && to && from > to) [from, to] = [to, from];
  const settings = await getSettings();
  const history = await getStudentHistory(user.studentId, {
    from,
    to,
    page,
    pageSize: 15,
  });
  return {
    history,
    timeZone: settings.timezone,
    page,
    from,
    to,
    today: todayLocalDate(settings.timezone),
  };
}

export function meta() {
  return [{ title: "سوابق حضور | سرو" }];
}

export default function StudentHistory({ loaderData }: Route.ComponentProps) {
  const { history, timeZone, from, to, today } = loaderData;
  const navigating = useNavigation().state !== "idle";
  const [params] = useSearchParams();
  const [filterOpen, setFilterOpen] = useState(false);
  const [fromValue, setFromValue] = useState(from ?? "");
  const [toValue, setToValue] = useState(to ?? "");
  const page = Number(params.get("page") ?? 1) || 1;

  // Follow the loader when the URL changes (apply, clear, back/forward).
  useEffect(() => {
    setFromValue(from ?? "");
    setToValue(to ?? "");
  }, [from, to]);

  const hasFilter = Boolean(from || to);

  return (
    <div>
      <PageHeader
        title="سوابق حضور"
        description={
          hasFilter
            ? `بازهٔ ${from ? formatJalali(from, "numeric") : "ابتدا"} تا ${to ? formatJalali(to, "numeric") : "امروز"} — ${toPersianDigits(history.total)} رکورد`
            : `مجموع ${toPersianDigits(history.total)} رکورد ثبت‌شده`
        }
        actions={
          <div className="relative">
            {filterOpen ? (
              <button
                type="button"
                aria-label="بستن"
                className="fixed inset-0 z-30 cursor-default"
                onClick={() => setFilterOpen(false)}
              />
            ) : null}
            <Button
              type="button"
              variant={hasFilter ? "primary" : "outline"}
              size="sm"
              icon="calendar"
              className="relative z-40"
              aria-expanded={filterOpen}
              onClick={() => setFilterOpen((open) => !open)}
            >
              بازه تاریخ
            </Button>
            {filterOpen ? (
              <div
                dir="rtl"
                className="fade-in absolute end-0 top-full z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-ink-200 bg-popover p-3 text-start text-popover-foreground shadow-pop"
              >
                <Form
                  method="get"
                  action="/me/history"
                  className="space-y-3"
                  onSubmit={() => setFilterOpen(false)}
                >
                  <p className="text-xs font-bold text-ink-800">
                    فیلتر بازهٔ تاریخ
                  </p>
                  <Field label="از تاریخ" htmlFor="history-from">
                    <JalaliDatePicker
                      name="from"
                      value={fromValue}
                      today={today}
                      onChange={setFromValue}
                      placeholder="بدون محدودیت"
                      clearable
                    />
                  </Field>
                  <Field label="تا تاریخ" htmlFor="history-to">
                    <JalaliDatePicker
                      name="to"
                      value={toValue}
                      today={today}
                      onChange={setToValue}
                      placeholder="بدون محدودیت"
                      clearable
                    />
                  </Field>
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      to="/me/history"
                      onClick={() => setFilterOpen(false)}
                      className="text-[0.6875rem] font-semibold text-ink-500 transition hover:text-ink-700"
                    >
                      حذف فیلتر
                    </Link>
                    <Button type="submit" size="sm" icon="check">
                      اعمال
                    </Button>
                  </div>
                </Form>
              </div>
            ) : null}
          </div>
        }
      />

      <Card className="overflow-hidden" data-tour-id="history-card">
        <CardHeader title="فهرست سوابق" icon="calendar" />
        {history.rows.length === 0 ? (
          <EmptyState
            title="سابقهای یافت نشد"
            description={
              hasFilter
                ? "در بازهٔ انتخاب‌شده رکوردی ثبت نشده است. بازه را تغییر دهید یا فیلتر را حذف کنید."
                : "هنوز رکورد حضوری برای شما ثبت نشده است."
            }
            icon="calendar"
            action={
              hasFilter ? (
                <LinkButton
                  to="/me/history"
                  size="sm"
                  variant="outline"
                  icon="x"
                >
                  حذف فیلتر
                </LinkButton>
              ) : (
                <LinkButton to="/me/attendance" size="sm" icon="clock">
                  ثبت حضور امروز
                </LinkButton>
              )
            }
          />
        ) : navigating ? (
          <div className="p-4">
            <TableSkeleton rows={4} columns={5} />
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[36rem] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                    <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">
                      تاریخ
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      ورود
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      خروج
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      مدت
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      منبع
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {history.rows.map((row) => (
                    <tr key={row.id} className="odd:bg-card even:bg-ink-50/40">
                      <td className="border-b border-ink-100 px-3 py-2.5 text-xs font-semibold text-ink-800">
                        {formatJalali(row.localDate, "weekday")}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
                        {formatClockFa(row.entryAt, timeZone)}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
                        {formatClockFa(row.exitAt, timeZone)}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-[0.6875rem] text-ink-600">
                        {formatMinutes(row.minutes)}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                        {row.entryStatus === "pending" ||
                        row.exitStatus === "pending" ? (
                          <Badge tone="amber">در انتظار تایید</Badge>
                        ) : (
                          <Badge
                            tone={row.entrySource === "admin" ? "sky" : "slate"}
                          >
                            {row.entrySource === "admin" ? "مدیر" : "خودکار"}
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-ink-100 sm:hidden">
              {history.rows.map((row) => {
                const pending =
                  row.entryStatus === "pending" || row.exitStatus === "pending";
                return (
                  <li key={row.id} className="px-4 py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-ink-800">
                        {formatJalali(row.localDate, "weekday")}
                      </p>
                      {pending ? (
                        <Badge tone="amber">در انتظار تایید</Badge>
                      ) : (
                        <Badge
                          tone={row.entrySource === "admin" ? "sky" : "slate"}
                        >
                          {row.entrySource === "admin" ? "مدیر" : "خودکار"}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-xl bg-ink-50 px-3 py-2">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-ink-500">ورود</span>
                        <span className="font-semibold text-ink-800 tabular">
                          {formatClockFa(row.entryAt, timeZone)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-ink-500">خروج</span>
                        <span className="font-semibold text-ink-800 tabular">
                          {formatClockFa(row.exitAt, timeZone)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[0.6875rem] text-ink-600">
                        <Icon
                          name="clock"
                          className="h-3.5 w-3.5 text-ink-400"
                        />
                        <span>{formatMinutes(row.minutes)}</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>

      {history.total > history.pageSize ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:gap-3">
          <PagerLink
            page={page - 1}
            disabled={page <= 1}
            from={from}
            to={to}
            label="قبلی"
            icon="chevron-right"
          />
          <span className="min-w-[6.5rem] text-center text-xs text-ink-500">
            صفحه {toPersianDigits(page)} از{" "}
            {toPersianDigits(
              Math.max(1, Math.ceil(history.total / history.pageSize)),
            )}
          </span>
          <PagerLink
            page={page + 1}
            disabled={page >= Math.ceil(history.total / history.pageSize)}
            from={from}
            to={to}
            label="بعدی"
            icon="chevron-left"
          />
        </div>
      ) : null}
    </div>
  );
}

function PagerLink({
  page,
  disabled,
  from,
  to,
  label,
  icon,
}: {
  page: number;
  disabled: boolean;
  from?: string;
  to?: string;
  label: string;
  icon: "chevron-left" | "chevron-right";
}) {
  const query = new URLSearchParams();
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  if (page > 1) query.set("page", String(page));
  if (disabled) {
    return (
      <span className="inline-flex h-9 min-h-11 select-none items-center justify-center gap-1.5 rounded-[10px] border border-ink-200 bg-ink-100 px-3 text-xs font-semibold text-ink-600 sm:min-h-0">
        <Icon name={icon} className="h-3.5 w-3.5" />
        {label}
      </span>
    );
  }
  const search = query.toString();
  return (
    <Link
      to={search ? `/me/history?${search}` : "/me/history"}
      className={buttonClass({
        variant: "outline",
        size: "sm",
        className: "h-11 sm:h-9",
      })}
    >
      <Icon name={icon} className="h-3.5 w-3.5" />
      {label}
    </Link>
  );
}
