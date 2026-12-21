import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { formatClockFa } from "~/shared/date";
import type { AttendanceState, PublicAttendanceRow } from "~/shared/types";
import { attendanceStatusLabel } from "~/shared/attendance";
import { Badge, cn } from "./ui";
import { Icon } from "./icons";
import { toPersianDigits } from "~/shared/persian";
import { isRowNavigationClick } from "~/lib/row-click";

export function PublicAttendanceTable({
  rows,
  timeZone,
  seatHref,
  nameHref,
  actions,
}: {
  rows: PublicAttendanceRow[];
  timeZone: string;
  seatHref?: (seatNo: number) => string;
  /** When provided, member names link here instead of to the seat map. */
  nameHref?: (row: PublicAttendanceRow) => string | null;
  /** Optional per-row controls (admin quick punch buttons). */
  actions?: (row: PublicAttendanceRow) => ReactNode;
}) {
  const navigate = useNavigate();

  // The member page link (route paths only); when present the whole row is
  // clickable, and clicks on the row's own controls are left alone.
  const memberHref = (row: PublicAttendanceRow) => {
    const href = nameHref?.(row);
    return href && href.startsWith("/") ? href : null;
  };
  const linkHref = (row: PublicAttendanceRow) =>
    nameHref?.(row) ?? (seatHref ? seatHref(row.seatNo) : null);
  const rowClick = (row: PublicAttendanceRow) => {
    const href = memberHref(row);
    if (!href) return undefined;
    return (event: React.MouseEvent) => {
      if (!isRowNavigationClick(event)) return;
      navigate(href);
    };
  };

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
        <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-ink-100 text-ink-500">
          <Icon name="clock" className="h-6 w-6" />
        </span>
        <p className="text-sm font-bold text-ink-700">
          هنوز کسی ورود ثبت نکرده است
        </p>
        <p className="mt-1 text-[0.6875rem] text-ink-500">
          با ثبت ورود، نام عضو در این فهرست نمایش داده می‌شود.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[42rem] border-separate border-spacing-0 text-sm">
          <caption className="sr-only">
            فهرست حاضران امروز بر اساس نام، شماره صندلی و ساعت‌های ورود و خروج
          </caption>
          <thead>
            <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
              <th
                scope="col"
                className="rounded-tr-xl border-b border-ink-200 px-3 py-3 text-right font-semibold"
              >
                ردیف
              </th>
              <th
                scope="col"
                className="border-b border-ink-200 px-3 py-3 text-right font-semibold"
              >
                نام و نام خانوادگی
              </th>
              <th
                scope="col"
                className="border-b border-ink-200 px-3 py-3 text-center font-semibold"
              >
                صندلی
              </th>
              <th
                scope="col"
                className="border-b border-ink-200 px-3 py-3 text-center font-semibold"
              >
                ورود اول
              </th>
              <th
                scope="col"
                className="border-b border-ink-200 px-3 py-3 text-center font-semibold"
              >
                خروج اول
              </th>
              <th
                scope="col"
                className="border-b border-ink-200 px-3 py-3 text-center font-semibold"
              >
                ورود دوم
              </th>
              <th
                scope="col"
                className={cn(
                  "border-b border-ink-200 px-3 py-3 text-center font-semibold",
                  !actions && "rounded-tl-xl",
                )}
              >
                خروج دوم
              </th>
              {actions ? (
                <th
                  scope="col"
                  className="rounded-tl-xl border-b border-ink-200 px-3 py-3 text-center font-semibold"
                >
                  اقدام
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr
                key={row.ref}
                onClick={rowClick(row)}
                className={cn(
                  "text-ink-700 odd:bg-card even:bg-ink-50/40 hover:bg-brand-50/40",
                  memberHref(row) && "cursor-pointer",
                )}
              >
                <td className="border-b border-ink-100 px-3 py-3 text-[0.6875rem] text-ink-500 tabular">
                  {toPersianDigits(index + 1)}
                </td>
                <td className="border-b border-ink-100 px-3 py-3">
                  {linkHref(row) ? (
                    memberHref(row) ? (
                      <Link
                        to={linkHref(row)!}
                        className="font-semibold text-ink-900 hover:text-brand-700 hover:underline"
                        title="نمایش پروفایل عضو"
                      >
                        {row.firstName} {row.lastName}
                      </Link>
                    ) : (
                      <a
                        href={linkHref(row)!}
                        className="font-semibold text-ink-900 hover:text-brand-700 hover:underline"
                        title="نمایش صندلی در نقشه سالن"
                      >
                        {row.firstName} {row.lastName}
                      </a>
                    )
                  ) : (
                    <span className="font-semibold text-ink-900">
                      {row.firstName} {row.lastName}
                    </span>
                  )}
                </td>
                <td className="border-b border-ink-100 px-3 py-3 text-center">
                  <span className="inline-flex min-w-8 items-center justify-center rounded-lg bg-brand-50 px-2 py-0.5 text-xs font-bold text-brand-700">
                    {toPersianDigits(row.seatNo)}
                  </span>
                </td>
                <TimeCell value={row.entry1} timeZone={timeZone} />
                <TimeCell value={row.exit1} timeZone={timeZone} />
                <TimeCell value={row.entry2} timeZone={timeZone} />
                <TimeCell value={row.exit2} timeZone={timeZone} />
                {actions ? (
                  <td className="border-b border-ink-100 px-3 py-3 text-center">
                    {actions(row)}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div role="list" aria-label="فهرست حاضران" className="space-y-2 p-3 md:hidden">
        {rows.map((row) => (
          <div
            key={row.ref}
            role="listitem"
            onClick={rowClick(row)}
            className={cn(
              "rounded-xl border border-ink-200 bg-card p-2.5",
              memberHref(row) && "cursor-pointer transition-colors hover:border-brand-200",
            )}
          >
            {/* Row 1: name | seat on the right, quick action on the left. */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 truncate text-sm font-bold text-ink-900">
                  {linkHref(row) ? (
                    memberHref(row) ? (
                      <Link
                        to={linkHref(row)!}
                        className="hover:text-brand-700 hover:underline"
                        title="نمایش پروفایل عضو"
                      >
                        {row.firstName} {row.lastName}
                      </Link>
                    ) : (
                      <a
                        href={linkHref(row)!}
                        className="hover:text-brand-700 hover:underline"
                        title="نمایش صندلی در نقشه سالن"
                      >
                        {row.firstName} {row.lastName}
                      </a>
                    )
                  ) : (
                    `${row.firstName} ${row.lastName}`
                  )}
                </span>
                <span aria-hidden="true" className="shrink-0 text-ink-300">
                  |
                </span>
                <span className="shrink-0 text-[0.6875rem] font-semibold text-ink-600">
                  صندلی {toPersianDigits(row.seatNo)}
                </span>
              </div>
              {actions ? <div className="shrink-0">{actions(row)}</div> : null}
            </div>
            {/* Row 2: both entry/exit pairs, compact. */}
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              <MiniTime label="ورود اول" value={row.entry1} timeZone={timeZone} />
              <MiniTime label="خروج اول" value={row.exit1} timeZone={timeZone} />
              <MiniTime label="ورود دوم" value={row.entry2} timeZone={timeZone} />
              <MiniTime label="خروج دوم" value={row.exit2} timeZone={timeZone} />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function TimeCell({
  value,
  timeZone,
}: {
  value: string | null;
  timeZone: string;
}) {
  return (
    <td className="border-b border-ink-100 px-3 py-3 text-center text-xs tabular">
      {value ? (
        <span className="font-semibold text-ink-700">
          {formatClockFa(value, timeZone)}
        </span>
      ) : (
        <span className="text-ink-500">—</span>
      )}
    </td>
  );
}

function MiniTime({
  label,
  value,
  timeZone,
}: {
  label: string;
  value: string | null;
  timeZone: string;
}) {
  return (
    <div className="rounded-lg bg-ink-50 px-1.5 py-1.5 text-center">
      <p className="text-[0.5625rem] font-medium text-ink-500">{label}</p>
      <p className="text-[0.6875rem] font-bold text-ink-700 tabular">
        {value ? formatClockFa(value, timeZone) : "—"}
      </p>
    </div>
  );
}

export function StatusBadge({ state }: { state: AttendanceState }) {
  const status = attendanceStatusLabel(state);
  const tone =
    status.tone === "complete"
      ? "green"
      : status.tone === "progress"
        ? "amber"
        : "slate";
  return (
    <Badge tone={tone} dot>
      {status.label}
    </Badge>
  );
}

const STEPS = [
  { key: "entry1", label: "ورود اول" },
  { key: "exit1", label: "خروج اول" },
  { key: "entry2", label: "ورود دوم" },
  { key: "exit2", label: "خروج دوم" },
] as const;

export function TodayTimeline({
  state,
  timeZone,
}: {
  state: AttendanceState;
  timeZone: string;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {STEPS.map((step) => {
        const value = state[step.key];
        const isNext = state.nextAction === step.key;
        const isPending = state.pendingAction === step.key;
        return (
          <div
            key={step.key}
            className={
              isPending
                ? "rounded-xl border border-warning-300 bg-warning-50 px-3 py-2.5"
                : isNext
                  ? "rounded-xl border border-warning-300 bg-warning-50 px-3 py-2.5"
                  : value
                    ? "rounded-xl border border-success-200 bg-success-50/60 px-3 py-2.5"
                    : "rounded-xl border border-ink-200 bg-card px-3 py-2.5"
            }
          >
            <div className="flex items-center justify-between gap-1">
              <p className="text-[0.625rem] font-semibold text-ink-600">
                {step.label}
              </p>
              {value ? (
                <Icon
                  name={isPending ? "warning" : "check"}
                  className={
                    isPending
                      ? "h-3.5 w-3.5 text-warning-600"
                      : "h-3.5 w-3.5 text-success-600"
                  }
                />
              ) : null}
            </div>
            <p
              className={
                value
                  ? "mt-1 text-sm font-extrabold text-ink-800 tabular"
                  : isNext
                    ? "mt-1 text-[0.6875rem] font-semibold text-warning-700"
                    : "mt-1 text-sm font-extrabold text-ink-500"
              }
            >
              {value
                ? formatClockFa(value, timeZone)
                : isPending
                  ? "در انتظار تایید"
                  : isNext
                    ? "در انتظار ثبت"
                    : "—"}
            </p>
            {isPending ? (
              <p className="mt-1 text-[0.5625rem] font-semibold text-warning-700">
                در انتظار تایید مدیر
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
