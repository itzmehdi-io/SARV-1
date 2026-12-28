import { Card, CardHeader } from "~/components/ui";
import { formatMinutes } from "~/lib/format";
import { formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";

/**
 * Lightweight report charts drawn with plain flex bars so they stay sharp in
 * print/PDF, need no charting dependency and expose their underlying numbers
 * as a real table for screen readers and keyboard users.
 */

export type HourlyDensityPoint = {
  hour: number;
  members: number;
  minutes: number;
};

export type WeeklyTrendViewPoint = {
  weekStart: string;
  weekEnd: string;
  presentMembers: number;
  sessions: number;
  minutes: number;
};

export function HourlyDensityBars({
  buckets,
  printMode = false,
}: {
  buckets: readonly HourlyDensityPoint[];
  printMode?: boolean;
}) {
  const max = Math.max(1, ...buckets.map((bucket) => bucket.members));
  const peak = buckets.reduce(
    (best, bucket) => (bucket.members > best.members ? bucket : best),
    buckets[0] ?? { hour: 0, members: 0, minutes: 0 },
  );
  const hasData = buckets.some((bucket) => bucket.members > 0);

  const table = (
    <table className="w-full min-w-[30rem] border-separate border-spacing-0 text-[0.6875rem]">
      <caption className="sr-only">
        داده‌های تراکم حضور در هر ساعت شبانه‌روز
      </caption>
      <thead>
        <tr className="bg-ink-50/80 text-ink-600">
          <th scope="col" className="border-b border-ink-200 px-2 py-1.5 text-right font-semibold">
            ساعت
          </th>
          <th scope="col" className="border-b border-ink-200 px-2 py-1.5 text-center font-semibold">
            اعضای حاضر
          </th>
          <th scope="col" className="border-b border-ink-200 px-2 py-1.5 text-center font-semibold">
            مجموع حضور
          </th>
        </tr>
      </thead>
      <tbody>
        {buckets.map((bucket) => (
          <tr key={bucket.hour}>
            <th scope="row" className="border-b border-ink-100 px-2 py-1 text-right font-semibold text-ink-700 tabular">
              {toPersianDigits(bucket.hour)} تا {toPersianDigits((bucket.hour + 1) % 24)}
            </th>
            <td className="border-b border-ink-100 px-2 py-1 text-center text-ink-800 tabular">
              {toPersianDigits(bucket.members)}
            </td>
            <td className="border-b border-ink-100 px-2 py-1 text-center text-ink-700 tabular">
              {bucket.minutes > 0 ? formatMinutes(bucket.minutes) : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="report-chart">
      {hasData ? (
        <p className="mb-3 text-[0.6875rem] leading-5 text-ink-600">
          اوج حضور: ساعت {toPersianDigits(peak.hour)} با{" "}
          {toPersianDigits(peak.members)} عضو حاضر
        </p>
      ) : (
        <p className="mb-3 text-[0.6875rem] leading-5 text-ink-500">
          برای این روز هنوز حضور تاییدشده‌ای ثبت نشده است.
        </p>
      )}

      <div
        dir="ltr"
        role="img"
        aria-label={`نمودار تراکم حضور ساعتی؛ بیشترین حضور در ساعت ${toPersianDigits(peak.hour)} با ${toPersianDigits(peak.members)} عضو`}
        className="pb-1"
      >
        <div className="flex items-end gap-1" style={{ height: "9rem" }}>
          {buckets.map((bucket) => {
            const barHeight =
              bucket.members === 0
                ? 0
                : Math.max(4, Math.round((bucket.members / max) * 100));
            return (
              <div
                key={bucket.hour}
                className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                title={`ساعت ${toPersianDigits(bucket.hour)}: ${toPersianDigits(bucket.members)} عضو، ${formatMinutes(bucket.minutes)}`}
              >
                <span className="text-[0.5625rem] font-semibold leading-none text-ink-600 tabular">
                  {bucket.members > 0 ? toPersianDigits(bucket.members) : ""}
                </span>
                <div
                  className="w-full rounded-t-md bg-brand-600 [-webkit-print-color-adjust:exact] [print-color-adjust:exact]"
                  style={{ height: `${barHeight}px` }}
                />
              </div>
            );
          })}
        </div>
        <div className="flex gap-1 pt-1">
          {buckets.map((bucket) => (
            <span
              key={bucket.hour}
              className="min-w-0 flex-1 text-center text-[0.5625rem] text-ink-500 tabular"
            >
              {bucket.hour % 2 === 0 ? toPersianDigits(bucket.hour) : ""}
            </span>
          ))}
        </div>
        <p className="mt-1 text-center text-[0.5625rem] text-ink-500">
          ساعت شبانه‌روز (۰ تا ۲۳) — ارتفاع میله‌ها: تعداد اعضای حاضر
        </p>
      </div>

      {printMode ? (
        <div className="report-chart__table mt-4 overflow-x-auto">{table}</div>
      ) : (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-semibold text-brand-700 outline-none hover:text-brand-800 focus-visible:ring-2 focus-visible:ring-ring/50">
            مشاهده داده‌های جدولی
          </summary>
          <div
            tabIndex={0}
            role="region"
            aria-label="جدول داده‌های تراکم حضور ساعتی"
            className="mt-2 overflow-x-auto"
          >
            {table}
          </div>
        </details>
      )}
    </div>
  );
}

export function WeeklyTrendBars({
  points,
  printMode = false,
}: {
  points: readonly WeeklyTrendViewPoint[];
  printMode?: boolean;
}) {
  const max = Math.max(1, ...points.map((point) => point.presentMembers));

  const table = (
    <table className="w-full min-w-[32rem] border-separate border-spacing-0 text-[0.6875rem]">
      <caption className="sr-only">داده‌های روند هفتگی حضور</caption>
      <thead>
        <tr className="bg-ink-50/80 text-ink-600">
          <th scope="col" className="border-b border-ink-200 px-2 py-1.5 text-right font-semibold">
            هفته
          </th>
          <th scope="col" className="border-b border-ink-200 px-2 py-1.5 text-center font-semibold">
            اعضای حاضر
          </th>
          <th scope="col" className="border-b border-ink-200 px-2 py-1.5 text-center font-semibold">
            رکوردها
          </th>
          <th scope="col" className="border-b border-ink-200 px-2 py-1.5 text-center font-semibold">
            مجموع حضور
          </th>
        </tr>
      </thead>
      <tbody>
        {points.map((point) => (
          <tr key={point.weekStart}>
            <th scope="row" className="border-b border-ink-100 px-2 py-1 text-right font-semibold text-ink-700">
              {formatJalali(point.weekStart, "numeric")} تا{" "}
              {formatJalali(point.weekEnd, "numeric")}
            </th>
            <td className="border-b border-ink-100 px-2 py-1 text-center text-ink-800 tabular">
              {toPersianDigits(point.presentMembers)}
            </td>
            <td className="border-b border-ink-100 px-2 py-1 text-center text-ink-700 tabular">
              {toPersianDigits(point.sessions)}
            </td>
            <td className="border-b border-ink-100 px-2 py-1 text-center text-ink-700 tabular">
              {point.minutes > 0 ? formatMinutes(point.minutes) : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="report-chart">
      <div
        dir="ltr"
        role="img"
        aria-label={`نمودار روند هفتگی حضور در ${toPersianDigits(points.length)} هفتهٔ اخیر`}
        className="pb-1"
      >
        <div
          className="flex items-end gap-2"
          style={{ height: "10rem" }}
        >
          {points.map((point) => {
            const barHeight =
              point.presentMembers === 0
                ? 0
                : Math.max(4, Math.round((point.presentMembers / max) * 104));
            return (
              <div
                key={point.weekStart}
                className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                title={`هفتهٔ ${formatJalali(point.weekStart, "numeric")} تا ${formatJalali(point.weekEnd, "numeric")}: ${toPersianDigits(point.presentMembers)} عضو، ${toPersianDigits(point.sessions)} رکورد، ${formatMinutes(point.minutes)}`}
              >
                <span className="text-[0.5625rem] font-semibold leading-none text-ink-600 tabular">
                  {point.presentMembers > 0
                    ? toPersianDigits(point.presentMembers)
                    : ""}
                </span>
                <div
                  className="w-full rounded-t-md bg-cypress-600 [-webkit-print-color-adjust:exact] [print-color-adjust:exact]"
                  style={{ height: `${barHeight}px` }}
                />
              </div>
            );
          })}
        </div>
        <div className="flex gap-2 pt-1">
          {points.map((point) => (
            <span
              key={point.weekStart}
              className="min-w-0 flex-1 text-center text-[0.5625rem] leading-4 text-ink-500"
              title={formatJalali(point.weekStart, "numeric")}
            >
              {formatJalali(point.weekStart, "monthDay")}
            </span>
          ))}
        </div>
        <p className="mt-1 text-center text-[0.5625rem] text-ink-500">
          هفته‌های شنبه تا جمعه — ارتفاع میله‌ها: تعداد اعضای حاضر
        </p>
      </div>

      {printMode ? (
        <div className="report-chart__table mt-4 overflow-x-auto">{table}</div>
      ) : (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-semibold text-brand-700 outline-none hover:text-brand-800 focus-visible:ring-2 focus-visible:ring-ring/50">
            مشاهده داده‌های جدولی
          </summary>
          <div
            tabIndex={0}
            role="region"
            aria-label="جدول داده‌های روند هفتگی حضور"
            className="mt-2 overflow-x-auto"
          >
            {table}
          </div>
        </details>
      )}
    </div>
  );
}

export function HourlyDensityChart({
  buckets,
  date,
  className,
}: {
  buckets: readonly HourlyDensityPoint[];
  date: string;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader
        title="تراکم حضور ساعتی"
        description={`${formatJalali(date, "weekday")} — تعداد اعضای حاضر در هر ساعت`}
        icon="clock"
      />
      <div className="p-3.5 sm:p-5">
        <HourlyDensityBars buckets={buckets} />
      </div>
    </Card>
  );
}

export function WeeklyTrendChart({
  points,
  className,
}: {
  points: readonly WeeklyTrendViewPoint[];
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader
        title="روند هفتگی حضور"
        description="اعضای حاضر در هر هفته (شنبه تا جمعه)"
        icon="calendar"
      />
      <div className="p-3.5 sm:p-5">
        <WeeklyTrendBars points={points} />
      </div>
    </Card>
  );
}
