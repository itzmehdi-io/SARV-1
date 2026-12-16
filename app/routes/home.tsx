import type { Route } from "./+types/home";
import { Link } from "react-router";
import { formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { isPresentNow } from "~/shared/attendance";
import { SEAT_HALLS, hallForSeat, type HallId } from "~/shared/seat-layout";
import { getPublicPayload, getDailyEntrantTrend } from "~/.server/services/attendance";
import { getPublicSeatMap } from "~/.server/services/seat-map";
import { getSessionUser } from "~/.server/session";
import { SITE_NAME } from "~/shared/constants";
import { useLiveAttendance } from "~/hooks/use-live-attendance";
import { PublicAttendanceTable } from "~/components/attendance";
import type { SeatCell } from "~/components/seat-map";
import { SeatBoard } from "~/components/seat-board";
import { BrandLogo } from "~/components/shell";
import { UserMenu } from "~/components/user-menu";
import { Icon, type IconName } from "~/components/icons";
import { Badge, buttonClass, Card } from "~/components/ui";
import { ThemeToggle } from "~/components/theme-toggle";
import { MessageBanners } from "~/components/message-banners";
import { AnimatedNumber } from "~/components/animated-number";
import { ChartCard } from "~/components/dui/chart-card";
import { KpiChart } from "~/components/dui/kpi-chart";
import { FlipButton } from "~/components/dui/flip-button";

export async function loader({ request }: Route.LoaderArgs) {
  const { listActiveMessages } = await import("~/.server/services/messages");
  const [payload, user, messages] = await Promise.all([
    getPublicPayload(),
    getSessionUser(request),
    listActiveMessages({ surface: "home" }),
  ]);
  const seatMap = await getPublicSeatMap(payload.date);
  const trend = await getDailyEntrantTrend(payload.timeZone, 7);
  return {
    ...payload,
    seatMap,
    trend,
    messages,
    user: user
      ? {
          role: user.role,
          name:
            user.role === "admin"
              ? user.displayName
              : `${user.firstName} ${user.lastName}`,
          seatNo: user.role === "student" ? user.seatNo : null,
        }
      : null,
  };
}

export function headers() {
  return { "Cache-Control": "no-store" };
}

export function meta() {
  return [{ title: SITE_NAME }];
}

function HomeSectionHeader({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description?: string;
  icon: IconName;
  action?: React.ReactNode;
}) {
  return (
    <div className="relative flex flex-wrap items-start justify-between gap-3 px-4 py-4 sm:px-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-50 to-brand-100 text-brand-700 ring-1 ring-inset ring-brand-200/70 dark:from-brand-950 dark:to-brand-900 dark:text-brand-300 dark:ring-brand-800">
          <Icon name={icon} className="h-4.5 w-4.5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-extrabold text-ink-900">{title}</h2>
          {description ? (
            <p className="mt-0.5 text-[11px] leading-5 text-ink-500">
              {description}
            </p>
          ) : null}
        </div>
      </div>
      {action ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>
      ) : null}
    </div>
  );
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { rows, date, timeZone, user, seatMap, messages, trend } = loaderData;
  const live = useLiveAttendance({ date, timeZone, rows });

  const seats = new Map<number, SeatCell>();
  const occupied = new Set(seatMap.occupied);
  const present = new Set(seatMap.present);
  const hallCounts: Partial<Record<HallId, number>> = {};
  for (const hall of SEAT_HALLS) hallCounts[hall.id] = 0;

  for (const seatNo of occupied) {
    const isPresent = present.has(seatNo);
    const name = seatMap.names[seatNo];
    const status = isPresent ? "حاضر" : "رزرو شده";
    seats.set(seatNo, {
      tone: isPresent ? "present" : "reserved",
      title: name ?? status,
    });
    const hall = hallForSeat(seatNo);
    if (hall) hallCounts[hall] = (hallCounts[hall] ?? 0) + 1;
  }

  // Everyone who recorded an approved entry today stays in the list even after
  // leaving; only the members still inside are counted as present.
  const presentNow = live.rows.filter(isPresentNow).length;

  const studentHref = (intent: "entry" | "exit") =>
    user?.role === "student"
      ? `/me/attendance?focus=${intent}`
      : user?.role === "admin"
        ? "/admin/attendance"
        : `/login?intent=${intent}`;

  const statusMeta =
    live.status === "live"
      ? { label: "به‌روزرسانی زنده", tone: "green" as const, dot: "bg-emerald-300" }
      : live.status === "connecting"
        ? { label: "در حال اتصال", tone: "amber" as const, dot: "bg-amber-300" }
        : { label: "اتصال مجدد…", tone: "slate" as const, dot: "bg-slate-300" };

  const activeHalls = SEAT_HALLS.filter(
    (hall) => (hallCounts[hall.id] ?? 0) > 0,
  ).length;

  return (
    <div className="min-h-screen bg-ink-100">
      <header className="border-b border-ink-200 bg-white">
        <div className="mx-auto flex min-w-0 flex-nowrap items-center gap-2 px-3 py-3 sm:mx-auto sm:max-w-7xl sm:gap-3 sm:px-4">
          <BrandLogo compact smallText className="sm:hidden" />
          <BrandLogo className="hidden sm:flex" />
          <div className="ms-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            {user ? (
              <UserMenu
                role={user.role}
                name={user.name}
                meta={
                  user.role === "admin"
                    ? "پنل مدیریت"
                    : user.seatNo && user.seatNo > 0
                      ? `صندلی ${toPersianDigits(user.seatNo)}`
                      : "در انتظار تایید"
                }
              />
            ) : (
              <>
                <Link
                  to="/register"
                  aria-label="ثبت نام عضو جدید"
                  className={buttonClass({ variant: "secondary", size: "sm" })}
                >
                  <Icon name="user-plus" className="h-4 w-4" />
                  <span className="hidden sm:inline">ثبت نام عضو جدید</span>
                </Link>
                <Link
                  to="/login"
                  aria-label="ورود به حساب"
                  className={buttonClass({ variant: "outline", size: "sm" })}
                >
                  <Icon name="login" className="h-4 w-4" />
                  <span className="hidden sm:inline">ورود به حساب</span>
                </Link>
              </>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-10 pt-5">
        <MessageBanners messages={messages} />
        <section className="relative isolate overflow-hidden rounded-[26px] bg-[#04211f] text-white shadow-[0_30px_80px_-34px_rgba(13,148,136,0.65)] ring-1 ring-white/10">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(125%_125%_at_82%_-12%,#0f766e_0%,#042f2e_45%,#020617_100%)]"
          />
          <div
            aria-hidden="true"
            className="dui-glow pointer-events-none absolute -inset-16 opacity-80"
          />
          <div
            aria-hidden="true"
            className="onboard-orb absolute -end-20 -top-24 h-72 w-72 rounded-full bg-brand-400/25 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="onboard-orb absolute -start-24 top-1/3 h-64 w-64 rounded-full bg-emerald-300/15 blur-3xl [animation-delay:-4.5s]"
          />
          <div
            aria-hidden="true"
            className="onboard-orb absolute -bottom-32 end-1/3 h-72 w-72 rounded-full bg-teal-500/10 blur-3xl [animation-delay:-2s]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[url('/sampad-dots.svg')] bg-repeat opacity-[0.12] [background-size:64px_64px] brightness-0 invert"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.045)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.045)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_78%)]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-300/80 to-transparent"
          />

          <div className="stagger-in relative px-5 py-7 sm:px-9 sm:py-9">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[11px] font-bold text-brand-100 backdrop-blur">
                <span
                  className={`live-dot h-1.5 w-1.5 rounded-full ${statusMeta.dot}`}
                />
                {statusMeta.label}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-brand-100/90 sm:text-sm">
                <Icon name="calendar" className="h-4 w-4 text-brand-300" />
                {formatJalali(live.date, "weekday")}
              </span>
            </div>

            <div className="relative mt-7 text-center">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-1/2 h-36 w-36 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-400/20 blur-2xl sm:h-44 sm:w-44"
              />
              <p className="relative mt-1 bg-gradient-to-b from-white via-brand-50 to-brand-300 bg-clip-text text-[62px] font-black leading-[0.95] tracking-tight text-transparent tabular drop-shadow-[0_8px_30px_rgba(45,212,191,0.35)] sm:text-[84px]">
                <AnimatedNumber value={live.rows.length} />
              </p>
              <p className="relative mt-2 text-xs font-bold text-brand-50 sm:text-sm">
                نفر امروز در کمپ حاضر بودند
              </p>
            </div>

            <div className="relative mt-7 flex flex-wrap items-center justify-center gap-3">
              <FlipButton
                asChild
                variant="secondary"
                size="md"
                iconLeft={<Icon name="clock" />}
                className="w-40 sm:w-44"
              >
                <Link to={studentHref("entry")}>ثبت ورود</Link>
              </FlipButton>

              <FlipButton
                asChild
                variant="inverse"
                size="md"
                iconLeft={<Icon name="logout" />}
                className="w-44"
              >
                <Link to={studentHref("exit")}>ثبت خروج</Link>
              </FlipButton>
            </div>

            <div className="relative mx-auto mt-7 grid max-w-xl grid-cols-3 gap-2">
              {[
                { label: "نفر حاضر در سالن ها", value: presentNow },
                { label: "صندلی فعال", value: seatMap.occupied.length },
                { label: "سالن فعال", value: activeHalls },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-white/10 bg-white/[0.055] px-2 py-2.5 text-center backdrop-blur-sm transition hover:border-white/20 hover:bg-white/[0.09]"
                >
                  <p className="text-lg font-black tabular text-white sm:text-xl">
                    {toPersianDigits(item.value)}
                  </p>
                  <p className="mt-0.5 text-[9px] font-semibold text-brand-200/80 sm:text-[10px]">
                    {item.label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <Card className="mt-5 overflow-hidden border-ink-200/80 shadow-[0_24px_60px_-42px_rgba(15,23,42,0.55)]">
          <HomeSectionHeader
            title="فهرست حضور امروز"
            icon="users"
            action={
              <>
                <Badge tone="slate">
                  {toPersianDigits(live.rows.length)} نفر
                </Badge>
                <Badge tone={statusMeta.tone} dot>
                  {statusMeta.label}
                </Badge>
              </>
            }
          />
          <div
            aria-hidden="true"
            className="h-px bg-gradient-to-l from-transparent via-brand-200/80 to-transparent"
          />
          <PublicAttendanceTable
            rows={live.rows}
            timeZone={live.timeZone}
            seatHref={(seatNo) => `#seat-${seatNo}`}
          />
        </Card>

        <Card className="mt-5 overflow-hidden border-ink-200/80 shadow-[0_24px_60px_-42px_rgba(15,23,42,0.55)]">
          <HomeSectionHeader
            title="حضور در ۷ روز اخیر"
            icon="calendar"
            description="تعداد اعضای دارای ورود تاییدشده در هر روز"
            action={
              <Badge tone="slate">{toPersianDigits(trend.length)} روز</Badge>
            }
          />
          <div
            aria-hidden="true"
            className="h-px bg-gradient-to-l from-transparent via-brand-200/80 to-transparent"
          />
          <div className="grid items-start gap-4 p-4 sm:p-5 lg:grid-cols-2">
            <KpiChart
              label="منحنی حضور"
              locale="fa-IR"
              data={trend.map((t) => ({
                id: t.date,
                label: formatJalali(t.date, "monthDay"),
                value: t.count,
              }))}
              formatPoint={(point, value) => `${value} نفر در ${point.label}`}
              className="w-full"
            />
            <ChartCard
              title="پراکندگی روزها"
              caption="نفر / روز"
              locale="fa-IR"
              data={trend.map((t) => ({
                id: t.date,
                label: formatJalali(t.date, "monthDay"),
                value: t.count,
              }))}
              className="w-full"
            />
          </div>
        </Card>

        <Card className="mt-5 overflow-hidden border-ink-200/80 shadow-[0_24px_60px_-42px_rgba(15,23,42,0.55)]">
          <HomeSectionHeader
            title="چیدمان صندلی‌های سالن"
            icon="seat"
            action={
              <Badge tone="slate">
                {toPersianDigits(seatMap.occupied.length)} صندلی فعال
              </Badge>
            }
          />
          <div className="relative border-t border-ink-100 bg-[radial-gradient(120%_100%_at_50%_0%,rgba(13,148,136,0.08),transparent_72%)] p-3 sm:p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(13,148,136,0.16)_1px,transparent_1px)] [background-size:18px_18px] opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_88%)]"
            />
            <div className="relative">
              <SeatBoard
                seats={seats}
                counts={hallCounts}
                wrapLabels
                legend={[
                  { tone: "present", label: "حاضر امروز" },
                  { tone: "reserved", label: "رزرو شده" },
                  { tone: "empty", label: "صندلی خالی" },
                ]}
              />
            </div>
          </div>
        </Card>

        <Card className="mt-5 overflow-hidden border-ink-200/80 shadow-[0_24px_60px_-42px_rgba(15,23,42,0.55)]">
          <HomeSectionHeader
            title="معرفی کمپ مطالعاتی"
            description="آشنایی با امکانات و فضای کمپ"
            icon="spark"
          />
          <div className="grid gap-4 border-t border-ink-100 p-4 sm:p-5 lg:grid-cols-3">
            {[
              { icon: "clock" as const, title: "حضور هوشمند", text: "ثبت سریع ورود و خروج با کارت و پیگیری زنده وضعیت." },
              { icon: "seat" as const, title: "چهار سالن مطالعه", text: "نقشهٔ دقیق صندلیها و انتخاب صندلی دلخواه." },
              { icon: "card" as const, title: "کارت عضویت", text: "کارت چاپی با بارکد دائمی برای کنترل اعتبار." },
            ].map((item) => (
              <div
                key={item.title}
                className="group relative overflow-hidden rounded-xl border border-ink-200 bg-gradient-to-b from-ink-50/70 to-ink-50/20 p-3.5 transition duration-300 hover:-translate-y-0.5 hover:border-brand-300/80 hover:shadow-[0_18px_36px_-28px_rgba(13,148,136,0.6)]"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -end-8 -top-8 h-20 w-20 rounded-full bg-brand-300/10 blur-2xl transition group-hover:bg-brand-300/20"
                />
                <span className="relative flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-brand-50 to-brand-100 text-brand-700 ring-1 ring-inset ring-brand-200/60 dark:from-brand-950 dark:to-brand-900 dark:text-brand-300 dark:ring-brand-800">
                  <Icon name={item.icon} className="h-4.5 w-4.5" />
                </span>
                <p className="relative mt-2 text-xs font-bold text-ink-800">{item.title}</p>
                <p className="relative mt-1 text-[11px] leading-5 text-ink-500">{item.text}</p>
              </div>
            ))}
          </div>
          <div className="border-t border-ink-100 p-4 sm:p-5">
            <div className="relative flex min-h-32 items-center justify-center overflow-hidden rounded-xl border border-dashed border-ink-300 bg-ink-50/40 px-4 text-center">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(13,148,136,0.14)_1px,transparent_1px)] [background-size:20px_20px] opacity-50 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]"
              />
              <div className="relative flex flex-col items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-200/70 dark:text-brand-300 dark:ring-brand-800">
                  <Icon name="spark" className="h-4 w-4" />
                </span>
                <p className="text-[11px] leading-5 text-ink-500">
                تصاویر کمپ و توضیحات کاملتر بهزودی در این بخش اضافه میشود.
              </p>
              </div>
            </div>
          </div>
        </Card>

        <div className="mt-5">
          <div
            aria-hidden="true"
            className="mx-auto h-px w-2/3 bg-gradient-to-l from-transparent via-ink-300 to-transparent"
          />
          <div className="mt-3 flex justify-center text-[10px] text-ink-400">
            <span>{SITE_NAME}</span>
          </div>
        </div>
      </main>
    </div>
  );
}
