import type { Route } from "./+types/me.dashboard";
import { Link } from "react-router";
import { requireStudent } from "~/.server/guards";
import { getTodayForStudent, getStudentHistory } from "~/.server/services/attendance";
import { getStudentPayments } from "~/.server/services/payments";
import { getStudent } from "~/.server/services/students";
import { ensureCardToken } from "~/.server/services/registrations";
import { getSettings } from "~/.server/services/settings";
import { formatJalali, formatDurationFa } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import {
  membershipRangeText,
  membershipState,
  membershipStatusText,
} from "~/shared/membership";
import { TodayTimeline } from "~/components/attendance";
import { LinkButton, Card, CardHeader, PageHeader, Stat, Badge, EmptyState, cn } from "~/components/ui";
import { Icon } from "~/components/icons";
import { MembershipCard } from "~/components/membership-card";
import {
  CardCodeSwitch,
  useCardCodeType,
} from "~/components/card-code-switcher";
import { formatToman } from "~/lib/format";
import { nextActionLabel } from "~/shared/attendance";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const [today, history, payments, settings, student, cardToken] =
    await Promise.all([
      getTodayForStudent(user.studentId),
      getStudentHistory(user.studentId, { pageSize: 5 }),
      getStudentPayments(user.studentId),
      getSettings(),
      getStudent(user.studentId),
      user.seatNo > 0 ? ensureCardToken(user.studentId) : Promise.resolve(null),
    ]);
  const totalPaid = payments.reduce((sum, p) => sum + p.amount, 0);
  const origin = new URL(request.url).origin;
  return {
    user,
    today,
    recent: history.rows,
    paymentCount: payments.length,
    totalPaid,
    lastPayment: payments[0] ?? null,
    campName: settings.campName,
    student,
    cardToken,
    passUrl: cardToken ? `${origin}/pass/${cardToken}` : null,
  };
}

export function meta() {
  return [{ title: "داشبورد من | سامانه هوشمند حضور و غیاب" }];
}

export default function StudentDashboard({ loaderData }: Route.ComponentProps) {
  const {
    user,
    today,
    recent,
    paymentCount,
    totalPaid,
    lastPayment,
    campName,
    student,
    cardToken,
    passUrl,
  } = loaderData;
  const [codeType, setCodeType] = useCardCodeType();
  const { state, timeZone } = today;
  const membershipInfo = membershipState(
    student?.membershipStart ?? user.membershipStart,
    student?.membershipEnd ?? user.membershipEnd,
    today.date,
  );

  return (
    <div>
      {membershipInfo.state === "expired" || membershipInfo.state === "none" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="flex items-center gap-2 text-[11px] font-semibold text-amber-800">
            <Icon name="warning" className="h-4 w-4 shrink-0" />
            {membershipInfo.state === "expired"
              ? "اعتبار عضویت شما تمام شده است. برای ادامه استفاده، درخواست تمدید بفرستید."
              : "اعتبار عضویت شما هنوز تعیین نشده است."}
          </p>
          <LinkButton to="/me/membership" size="sm" variant="outline" icon="ticket">
            ثبت نام / تمدید عضویت
          </LinkButton>
        </div>
      ) : null}

      <PageHeader
        title={`سلام ${user.firstName} جان`}
        description="خلاصه وضعیت حضور، عضویت و پرداخت‌های شما در یک نگاه."
        actions={
          <LinkButton to="/me/attendance" icon="clock">
            ثبت حضور امروز
          </LinkButton>
        }
      />

      <Card className="mb-4 overflow-hidden" data-tour-id="member-today">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="text-sm font-bold text-ink-900">حضور امروز</h2>
          </div>
          <Badge
            tone={
              state.pendingAction
                ? "amber"
                : state.completed
                  ? "green"
                  : state.entry1
                    ? "amber"
                    : "slate"
            }
            dot
          >
            {state.pendingAction
              ? "در انتظار تایید مدیر"
              : state.completed
                ? "ثبت امروز کامل است"
                : state.entry1
                  ? `مرحله بعد: ${nextActionLabel(state.nextAction)}`
                  : "هنوز ورودی ثبت نشده"}
          </Badge>
        </div>
        <div className="p-4 sm:p-5">
          <TodayTimeline state={state} timeZone={timeZone} />
        </div>
      </Card>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" data-tour-id="member-stats">
        <Stat label="صندلی" value={user.seatNo > 0 ? toPersianDigits(user.seatNo) : "—"} icon="seat" tone="brand" />
        <Stat
          label="تعداد پرداخت"
          value={toPersianDigits(paymentCount)}
          icon="card"
          tone="sky"
        />
        <Stat
          label="مجموع پرداخت‌ها"
          value={formatToman(totalPaid)}
          valueTitle={formatToman(totalPaid)}
          icon="check-circle"
          tone="green"
        />
        <Stat
          label="آخرین پرداخت"
          value={lastPayment ? formatToman(lastPayment.amount) : "-"}
          valueTitle={lastPayment ? formatToman(lastPayment.amount) : undefined}
          hint={lastPayment ? formatJalali(lastPayment.paidOn) : "بدون پرداخت"}
          icon="calendar"
          tone="amber"
        />
        <Stat
          label="اعتبار عضویت"
          value={
            student?.membershipEnd
              ? formatJalali(student.membershipEnd, "numeric")
              : "—"
          }
          hint={membershipStatusText(
            student?.membershipStart ?? null,
            student?.membershipEnd ?? null,
            today.date,
          )}
          icon="ticket"
          tone={membershipInfo.state === "expired" ? "red" : "green"}
        />
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        {student && cardToken && passUrl ? (
          <Card className="overflow-hidden lg:order-2 lg:col-span-2">
            <CardHeader
              title="کارت عضویت"
              description={membershipRangeText(
                student.membershipStart,
                student.membershipEnd,
              )}
              icon="card"
            />
            <div className="p-4 sm:p-5">
              <div className="mx-auto mb-3 flex max-w-md flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-ink-600">
                  نوع کد روی کارت
                </span>
                <CardCodeSwitch value={codeType} onChange={setCodeType} />
              </div>
              <div className="mx-auto max-w-md">
                <MembershipCard
                  student={{
                    firstName: student.firstName,
                    lastName: student.lastName,
                    nationalId: student.nationalId,
                    seatNo: student.seatNo,
                    grade: student.grade,
                    school: student.school,
                    membershipStart: student.membershipStart,
                    membershipEnd: student.membershipEnd,
                    token: cardToken,
                  }}
                  campName={campName}
                  passUrl={passUrl}
                  codeType={codeType}
                />
              </div>
              <div className="mt-4 flex justify-center">
                <LinkButton to="/me/card" variant="outline" size="sm" icon="printer">
                  چاپ کارت
                </LinkButton>
              </div>
            </div>
          </Card>
        ) : (
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4 lg:order-2 lg:col-span-2">
            <div className="flex items-center gap-2">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <Icon name="ticket" className="h-5 w-5" />
              </span>
              <div>
                <p className="text-xs font-bold text-ink-800">
                  هنوز عضو فعال کمپ نیستید
                </p>
                <p className="mt-0.5 text-[10px] text-ink-500">
                  صندلی و رسید پرداخت را ارسال کنید تا کارت عضویت شما صادر شود.
                </p>
              </div>
            </div>
            <LinkButton to="/me/membership" size="sm" icon="ticket">
              ثبت نام / تمدید عضویت
            </LinkButton>
          </Card>
        )}

        <Card className="lg:order-1" data-tour-id="member-quick">
          <CardHeader title="دسترسی سریع" icon="spark" />
          <div className="grid grid-cols-2 gap-2 p-4">
            {[
              {
                to: "/me/attendance",
                label: "ثبت حضور",
                icon: "clock" as const,
                tone: "from-emerald-50 to-emerald-100 text-emerald-700 ring-emerald-100",
              },
              {
                to: "/me/membership",
                label: "ثبت نام / تمدید",
                icon: "ticket" as const,
                tone: "from-amber-50 to-amber-100 text-amber-700 ring-amber-100",
              },
              {
                to: "/me/card",
                label: "کارت عضویت",
                icon: "card" as const,
                tone: "from-sky-50 to-sky-100 text-sky-700 ring-sky-100",
              },
              {
                to: "/me/history",
                label: "سوابق",
                icon: "calendar" as const,
                tone: "from-brand-50 to-brand-100 text-brand-700 ring-brand-100 dark:from-brand-950 dark:to-brand-900 dark:text-brand-300 dark:ring-brand-800",
              },
              {
                to: "/me/payments",
                label: "پرداخت‌ها",
                icon: "card" as const,
                tone: "from-violet-50 to-violet-100 text-violet-700 ring-violet-100 dark:from-violet-950 dark:to-violet-900 dark:text-violet-300 dark:ring-violet-800",
              },
              {
                to: "/me/profile",
                label: "پروفایل",
                icon: "user" as const,
                tone: "from-ink-50 to-ink-100 text-ink-600 ring-ink-200 dark:from-slate-800 dark:to-slate-900 dark:text-slate-200 dark:ring-slate-700",
              },
            ].map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="group flex flex-col items-center gap-2 rounded-2xl border border-ink-200/80 bg-white px-2 py-4 text-center shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md"
              >
                <span
                  className={cn(
                    "flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ring-1 ring-inset transition group-hover:scale-105",
                    item.tone,
                  )}
                >
                  <Icon name={item.icon} className="h-5 w-5" />
                </span>
                <span className="text-[11px] font-bold text-ink-700">
                  {item.label}
                </span>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <Card data-tour-id="member-recent">
        <CardHeader
          title="آخرین سوابق حضور"
          icon="calendar"
          action={
            <Link
              to="/me/history"
              className="flex items-center gap-1 text-[11px] font-bold text-brand-700 hover:underline"
            >
              همه سوابق
              <Icon name="chevron-left" className="h-3.5 w-3.5" />
            </Link>
          }
        />
        {recent.length === 0 ? (
          <EmptyState
            title="سابقهای ثبت نشده است"
            description="با ثبت اولین ورود، سوابق شما اینجا نمایش داده میشود."
            icon="calendar"
            action={
              <LinkButton to="/me/attendance" size="sm" icon="clock">
                ثبت حضور امروز
              </LinkButton>
            }
          />
        ) : (
          <ul className="divide-y divide-ink-100">
            {recent.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 transition hover:bg-ink-50/60 sm:px-5"
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-100">
                    <Icon name="check" className="h-4 w-4" />
                  </span>
                  <p className="text-xs font-bold text-ink-800">
                    {formatJalali(row.localDate, "weekday")}
                  </p>
                </div>
                <span className="rounded-full bg-ink-100 px-2.5 py-0.5 text-[10px] font-bold text-ink-600 tabular">
                  {formatDurationFa(row.minutes)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
