import type { Route } from "./+types/me.dashboard";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { requireStudent } from "~/.server/guards";
import { publicOrigin } from "~/.server/origin";
import {
  getStudentAverageAttendanceMinutes,
  getStudentHistory,
  getTodayForStudent,
} from "~/.server/services/attendance";
import { getStudentPayments } from "~/.server/services/payments";
import { getStudent } from "~/.server/services/students";
import {
  ensureCardToken,
  hasPendingRegistration,
} from "~/.server/services/registrations";
import { getSettings } from "~/.server/services/settings";
import { formatJalali, formatDurationFa, todayLocalDate } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import {
  membershipEndText,
  membershipState,
  membershipStatusText,
} from "~/shared/membership";
import { TodayTimeline } from "~/components/attendance";
import { Alert, LinkButton, Card, CardHeader, MobileStatTable, PageHeader, Stat, Badge, EmptyState, Toast, cn } from "~/components/ui";
import { Icon } from "~/components/icons";
import { MembershipCard } from "~/components/membership-card";
import { formatToman } from "~/lib/format";
import { nextActionLabel } from "~/shared/attendance";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const settings = await getSettings();
  const localToday = todayLocalDate(settings.timezone);
  // Unapproved/expired members still get the panel shell, but none of the
  // dashboard data is loaded until an admin confirms their membership.
  const membership = membershipState(
    user.membershipStart,
    user.membershipEnd,
    localToday,
  );
  if (membership.state !== "active") {
    const pendingApproval = await hasPendingRegistration(user.studentId);
    return {
      locked: true as const,
      user,
      pendingApproval,
      expired: membership.state === "expired",
    };
  }
  const [today, history, averageAttendanceMinutes, payments, student, cardToken] =
    await Promise.all([
      getTodayForStudent(user.studentId),
      getStudentHistory(user.studentId, { pageSize: 5 }),
      getStudentAverageAttendanceMinutes(user.studentId),
      getStudentPayments(user.studentId),
      getStudent(user.studentId),
      user.seatNo > 0 ? ensureCardToken(user.studentId) : Promise.resolve(null),
    ]);
  const totalPaid = payments.reduce((sum, p) => sum + p.amount, 0);
  const origin = publicOrigin(request);
  return {
    locked: false as const,
    user,
    today,
    recent: history.rows,
    paymentCount: payments.length,
    totalPaid,
    averageAttendanceMinutes,
    lastPayment: payments[0] ?? null,
    student: student ? { ...student, passwordPlain: null } : student,
    cardToken,
    passUrl: cardToken ? `${origin}/pass/${cardToken}` : null,
    orgName: settings.orgName,
    orgLogo: settings.orgLogo,
  };
}

export function meta() {
  return [{ title: "داشبورد من | سرو" }];
}

const LOCKED_STAT_SKELETON = [
  { label: "صندلی", tone: "bg-brand-100" },
  { label: "میانگین مدت حضور", tone: "bg-info-100" },
  { label: "مجموع پرداخت‌ها", tone: "bg-cypress-100" },
  { label: "آخرین پرداخت", tone: "bg-warning-100" },
  { label: "اعتبار عضویت", tone: "bg-cypress-100" },
];

const LOCKED_QUICK_LINKS = [
  "ثبت حضور",
  "تمدید عضویت",
  "کارت عضویت",
  "سوابق",
  "پرداخت‌ها",
  "پروفایل",
];

/** Decorative dashboard skeleton shown blurred and inert behind the lock card. */
function LockedDashboardShell() {
  return (
    <div
      aria-hidden="true"
      inert
      data-testid="locked-dashboard-backdrop"
      className="pointer-events-none select-none space-y-4 opacity-55 blur-[3px]"
    >
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-ink-100 px-4 py-3.5 sm:px-5">
          <h2 className="text-sm font-bold text-ink-900">وضعیت حضور امروز</h2>
          <span className="h-6 w-28 rounded-full bg-ink-100" />
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-4 sm:p-5">
          {["ورود اول", "خروج اول", "ورود دوم", "خروج دوم"].map((label) => (
            <div
              key={label}
              className="rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-3"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[0.625rem] font-semibold text-ink-500">
                  {label}
                </span>
                <span className="h-3.5 w-3.5 rounded-full bg-ink-200" />
              </div>
              <span className="mt-2 block h-5 w-16 rounded-md bg-ink-200" />
            </div>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6 xl:grid-cols-5">
        {LOCKED_STAT_SKELETON.map((item, index) => (
          <div
            key={item.label}
            className={cn(
              "relative overflow-hidden rounded-2xl border border-ink-200 bg-card p-3.5 ps-4 shadow-card sm:p-3 sm:ps-4",
              index < 2
                ? "sm:col-span-3 md:col-span-2 xl:col-span-1"
                : index < 3
                  ? "sm:col-span-2 md:col-span-2 xl:col-span-1"
                  : "sm:col-span-2 md:col-span-3 xl:col-span-1",
            )}
          >
            <span className="absolute inset-y-4 start-0 w-1 rounded-e-full bg-ink-300" />
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-medium leading-5 text-ink-500">
                {item.label}
              </span>
              <span className={cn("h-8 w-8 shrink-0 rounded-lg", item.tone)} />
            </div>
            <span className="mt-2 block h-6 w-24 rounded-md bg-ink-200" />
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="overflow-hidden lg:order-2 lg:col-span-2">
          <CardHeader title="کارت عضویت" icon="card" />
          <div className="p-4 sm:p-5">
            <div className="mx-auto flex h-44 max-w-md items-center justify-center rounded-2xl border border-ink-200 bg-gradient-to-l from-brand-50 to-ink-50">
              <Icon name="card" className="h-10 w-10 text-brand-200" />
            </div>
          </div>
        </Card>
        <Card className="order-first lg:order-1">
          <CardHeader title="دسترسی سریع" icon="spark" />
          <div className="grid grid-cols-3 gap-2 p-3 sm:p-4">
            {LOCKED_QUICK_LINKS.map((label) => (
              <div
                key={label}
                className="flex flex-col items-center gap-1.5 rounded-xl border border-ink-200/80 bg-ink-50/50 px-1.5 py-3 text-center sm:gap-2 sm:rounded-2xl sm:px-2 sm:py-4"
              >
                <span className="h-9 w-9 rounded-xl bg-ink-200/70 sm:h-10 sm:w-10" />
                <span className="text-[0.625rem] font-bold leading-4 text-ink-700 sm:text-[0.6875rem]">
                  {label}
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader title="آخرین سوابق حضور" icon="calendar" />
        <ul className="divide-y divide-ink-100">
          {[0, 1].map((row) => (
            <li
              key={row}
              className="flex items-center justify-between gap-2 px-4 py-3 sm:px-5"
            >
              <div className="flex items-center gap-2.5">
                <span className="h-8 w-8 rounded-xl bg-ink-100" />
                <span className="h-3.5 w-28 rounded-full bg-ink-200" />
              </div>
              <span className="h-5 w-20 rounded-full bg-ink-100" />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function LockedMemberDashboard({
  firstName,
  pendingApproval,
  expired,
}: {
  firstName: string;
  pendingApproval: boolean;
  expired: boolean;
}) {
  const cardMessage = expired
    ? "برای استفاده از پنل کاربری خود، از بخش «تمدید عضویت» صندلی مورد نظر خود را انتخاب و رسید پرداخت خود را بارگذاری کنید. پس از تایید، پنل شما مجدداً فعال می‌شود."
    : "برای استفاده از پنل کاربری خود، از بخش «تمدید عضویت» صندلی مورد نظر خود را انتخاب و رسید پرداخت خود را بارگذاری کنید. پس از تایید، پنل شما فعال می‌شود.";
  const alertMessage = expired
    ? cardMessage
    : pendingApproval
      ? "درخواست عضویت شما در صف بررسی است. پس از تایید، پنل شما فعال می‌شود."
      : cardMessage;
  return (
    <div>
      <PageHeader title={`سلام ${firstName} جان`} />
      <Alert
        tone="warning"
        title="ابتدا عضویت خود را فعال کنید"
        className="no-print mb-4"
        action={
          <LinkButton
            to="/me/membership"
            icon="ticket"
            size="sm"
            className="w-full sm:w-auto"
          >
            تمدید عضویت
          </LinkButton>
        }
      >
        <p className="min-w-0 text-xs leading-6">{alertMessage}</p>
      </Alert>
      <div className="relative">
        <LockedDashboardShell />
        <div className="absolute inset-0 z-10 flex items-center justify-center p-4">
          <Card
            className="w-full max-w-xl p-6 text-center shadow-pop"
            data-testid="locked-membership-card"
          >
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-warning-100 text-warning-700">
              <Icon name="lock" className="h-6 w-6" />
            </span>
            <h2 className="mt-3 text-base font-extrabold text-ink-900">
              {expired
                ? "اعتبار عضویت شما به پایان رسیده است"
                : "عضویت شما هنوز تایید نشده است"}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-xs leading-6 text-ink-500">
              {cardMessage}
            </p>
            <div className="mt-5 flex justify-center">
              <LinkButton to="/me/membership" icon="ticket" size="lg">
                تمدید عضویت
              </LinkButton>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function StudentDashboard({ loaderData }: Route.ComponentProps) {
  if (loaderData.locked) {
    return (
      <LockedMemberDashboard
        firstName={loaderData.user.firstName}
        pendingApproval={loaderData.pendingApproval}
        expired={loaderData.expired}
      />
    );
  }
  const {
    user,
    today,
    recent,
    paymentCount,
    totalPaid,
    averageAttendanceMinutes,
    lastPayment,
    student,
    cardToken,
    passUrl,
    orgName,
    orgLogo,
  } = loaderData;
  const { state, timeZone } = today;
  const [params, setParams] = useSearchParams();
  // Arriving from /apply right after approval: show the success message once,
  // then drop the query flag so a reload does not repeat it.
  const [approvedToast] = useState(
    () => params.get("approved") === "1",
  );
  useEffect(() => {
    if (params.get("approved") !== "1") return;
    const next = new URLSearchParams(params);
    next.delete("approved");
    setParams(next, { replace: true });
  }, [params, setParams]);
  const membershipInfo = membershipState(
    student?.membershipStart ?? user.membershipStart,
    student?.membershipEnd ?? user.membershipEnd,
    today.date,
  );

  return (
    <div>
      {approvedToast ? (
        <Toast tone="success">درخواست شما با موفقیت تایید شد</Toast>
      ) : null}
      {membershipInfo.state === "expired" || membershipInfo.state === "none" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warning-200 bg-warning-50 px-4 py-3">
          <p className="flex items-center gap-2 text-[0.6875rem] font-semibold text-warning-800">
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
        actions={
          <LinkButton to="/me/attendance" icon="clock">
            ثبت حضور امروز
          </LinkButton>
        }
      />

      <Card className="mb-4 overflow-hidden" data-tour-id="member-today">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="text-sm font-bold text-ink-900">وضعیت حضور امروز</h2>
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

      <div className="mb-4" data-tour-id="member-stats">
        <MobileStatTable
          layout="rows"
          items={[
            {
              label: "صندلی",
              value:
                user.seatNo > 0 ? toPersianDigits(user.seatNo) : "—",
            },
            {
              label: "میانگین مدت حضور",
              value: formatDurationFa(averageAttendanceMinutes),
            },
            {
              label: "مجموع پرداخت‌ها",
              value: formatToman(totalPaid),
              hint: `از مجموع ${toPersianDigits(paymentCount)} پرداخت`,
            },
            {
              label: "آخرین پرداخت",
              value: lastPayment
                ? formatToman(lastPayment.amount)
                : "بدون پرداخت",
            },
            {
              label: "اعتبار عضویت",
              value: student?.membershipEnd
                ? formatJalali(student.membershipEnd, "numeric")
                : "—",
            },
          ]}
        />
        <div className="hidden grid-cols-6 gap-3 sm:grid xl:grid-cols-5">
          <Stat
            className="col-span-3 md:col-span-2 xl:col-span-1"
            label="صندلی"
            value={user.seatNo > 0 ? toPersianDigits(user.seatNo) : "—"}
            icon="seat"
            tone="brand"
          />
          <Stat
            className="col-span-3 md:col-span-2 xl:col-span-1"
            label="میانگین مدت حضور"
            value={formatDurationFa(averageAttendanceMinutes)}
            icon="clock"
            tone="sky"
          />
          <Stat
            className="col-span-2 md:col-span-2 xl:col-span-1"
            label="مجموع پرداخت‌ها"
            value={formatToman(totalPaid)}
            valueTitle={formatToman(totalPaid)}
            hint={`از مجموع ${toPersianDigits(paymentCount)} پرداخت`}
            icon="check-circle"
            tone="green"
          />
          <Stat
            className="col-span-2 md:col-span-3 xl:col-span-1"
            label="آخرین پرداخت"
            value={lastPayment ? formatToman(lastPayment.amount) : "-"}
            valueTitle={lastPayment ? formatToman(lastPayment.amount) : undefined}
            hint={lastPayment ? formatJalali(lastPayment.paidOn) : "بدون پرداخت"}
            icon="calendar"
            tone="amber"
          />
          <Stat
            className="col-span-2 md:col-span-3 xl:col-span-1"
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
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        {student && cardToken && passUrl ? (
          <Card className="overflow-hidden lg:order-2 lg:col-span-2">
            <CardHeader
              title="کارت عضویت"
              description={membershipEndText(student.membershipEnd)}
              icon="card"
            />
            <div className="p-4 sm:p-5">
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
                  passUrl={passUrl}
                  orgName={orgName}
                  orgLogo={orgLogo}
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
                <p className="mt-0.5 text-[0.625rem] text-ink-500">
                  صندلی و رسید پرداخت را ارسال کنید تا کارت عضویت شما صادر شود.
                </p>
              </div>
            </div>
            <LinkButton to="/me/membership" size="sm" icon="ticket">
              ثبت نام / تمدید عضویت
            </LinkButton>
          </Card>
        )}

        <Card className="order-first lg:order-1" data-tour-id="member-quick">
          <CardHeader title="دسترسی سریع" icon="spark" />
          <div className="grid grid-cols-3 gap-2 p-3 sm:p-4">
            {[
              {
                to: "/me/attendance",
                label: "ثبت حضور",
                icon: "clock" as const,
                tone: "bg-cypress-50 text-cypress-700 ring-cypress-100",
              },
              {
                to: "/me/membership",
                label: "تمدید عضویت",
                icon: "ticket" as const,
                tone: "bg-warning-50 text-warning-700 ring-warning-100",
              },
              {
                to: "/me/card",
                label: "کارت عضویت",
                icon: "card" as const,
                tone: "bg-brand-50 text-brand-700 ring-brand-100",
              },
              {
                to: "/me/history",
                label: "سوابق",
                icon: "calendar" as const,
                tone: "bg-brand-50 text-brand-700 ring-brand-100",
              },
              {
                to: "/me/payments",
                label: "پرداخت‌ها",
                icon: "card" as const,
                tone: "bg-cypress-50 text-cypress-700 ring-cypress-100",
              },
              {
                to: "/me/profile",
                label: "پروفایل",
                icon: "user" as const,
                tone: "bg-ink-100 text-ink-600 ring-ink-200",
              },
            ].map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="group flex flex-col items-center gap-1.5 rounded-xl border border-ink-200/80 bg-ink-50/50 px-1.5 py-3 text-center transition duration-200 hover:-translate-y-0.5 hover:border-brand-200 hover:bg-ink-50 hover:shadow-card sm:gap-2 sm:rounded-2xl sm:px-2 sm:py-4"
              >
                <span
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-xl ring-1 ring-inset transition group-hover:scale-105 sm:h-10 sm:w-10",
                    item.tone,
                  )}
                >
                  <Icon name={item.icon} className="h-[1.125rem] w-[1.125rem] sm:h-5 sm:w-5" />
                </span>
                <span className="text-[0.625rem] font-bold leading-4 text-ink-700 sm:text-[0.6875rem]">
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
              className="flex items-center gap-1 text-[0.6875rem] font-bold text-brand-700 hover:underline"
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
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-success-50 text-success-600 ring-1 ring-inset ring-success-100">
                    <Icon name="check" className="h-4 w-4" />
                  </span>
                  <p className="text-xs font-bold text-ink-800">
                    {formatJalali(row.localDate, "weekday")}
                  </p>
                </div>
                <span className="rounded-full bg-ink-100 px-2.5 py-0.5 text-[0.625rem] font-bold text-ink-600 tabular">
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
