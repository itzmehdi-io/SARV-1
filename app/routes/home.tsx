import type { Route } from "./+types/home";
import type { CSSProperties } from "react";
import { Link } from "react-router";
import { formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { isPresentNow } from "~/shared/attendance";
import { SEAT_HALLS, hallForSeat, type HallId } from "~/shared/seat-layout";
import { getPublicPayload } from "~/.server/services/attendance";
import { getSettings } from "~/.server/services/settings";
import { getPublicSeatMap } from "~/.server/services/seat-map";
import { getSessionUser } from "~/.server/session";
import { releaseExpiredSeats } from "~/.server/services/membership-seats";
import { membershipState } from "~/shared/membership";
import { SITE_NAME } from "~/shared/constants";
import { useLiveAttendance } from "~/hooks/use-live-attendance";
import { PublicAttendanceTable } from "~/components/attendance";
import type { SeatCell } from "~/components/seat-map";
import { SeatBoard } from "~/components/seat-board";
import { BrandLogo } from "~/components/shell";
import { BrandMark } from "~/components/brand-mark";
import { UserMenu } from "~/components/user-menu";
import { Icon, type IconName } from "~/components/icons";
import { Badge, buttonClass, Card, Carousel, cn } from "~/components/ui";
import { MessageBanners } from "~/components/message-banners";
import { AnimatedNumber } from "~/components/animated-number";
import {
  FillButton,
  HeroIntro,
  HeroSnow,
  TextSwap,
} from "~/components/animations";
import { campIntroBoxWidthClass } from "~/shared/camp-intro";

export async function loader({ request }: Route.LoaderArgs) {
  await releaseExpiredSeats();
  const { listActiveMessages } = await import("~/.server/services/messages");
  const [payload, user, messages, settings] = await Promise.all([
    getPublicPayload(),
    getSessionUser(request),
    listActiveMessages({ surface: "home" }),
    getSettings(),
  ]);
  const seatMap = settings.showPublicSeats
    ? await getPublicSeatMap(payload.date)
    : { occupied: [], present: [], names: {} };
  const userMembershipState =
    user?.role === "student"
      ? membershipState(
          user.membershipStart,
          user.membershipEnd,
          payload.date,
        ).state
      : null;
  return {
    ...payload,
    seatMap,
    showAttendance: settings.showPublicAttendance,
    showSeats: settings.showPublicSeats,
    messages,
    campName: settings.campName,
    campIntroBoxes: settings.campIntroBoxes,
    campGallery: settings.campGallery,
    user: user
      ? {
          role: user.role,
          name:
            user.role === "admin"
              ? user.displayName
              : `${user.firstName} ${user.lastName}`,
          seatNo: user.role === "student" ? user.seatNo : null,
          membershipActive: userMembershipState === "active",
          membershipExpired: userMembershipState === "expired",
        }
      : null,
  };
}

export function headers() {
  return { "Cache-Control": "no-store" };
}

export function meta() {
  return [{ title: "سرو | سامانه هوشمند حضور و غیاب" }];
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
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-4 py-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
          <Icon name={icon} className="h-[1.125rem] w-[1.125rem]" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[0.9375rem] font-bold leading-6 text-ink-900">
            {title}
          </h2>
          {description ? (
            <p className="text-xs leading-5 text-ink-500">{description}</p>
          ) : null}
        </div>
      </div>
      {action ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {action}
        </div>
      ) : null}
    </div>
  );
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const {
    rows,
    date,
    timeZone,
    user,
    seatMap,
    messages,
    showAttendance,
    showSeats,
    campName,
    campIntroBoxes,
    campGallery,
  } = loaderData;
  const live = useLiveAttendance({ date, timeZone, rows });
  const galleryItems = campGallery.map((image) => ({
    id: image.id,
    src: image.src,
    title: image.caption.trim() || undefined,
    alt: image.caption.trim() || "تصویر کمپ مطالعاتی",
  }));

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

  const attendanceHref =
    user?.role === "admin"
      ? "/admin/attendance"
      : user?.role === "student" && !user.membershipActive
        ? "/me"
        : "/me/attendance";
  const registerHref =
    user?.role === "student"
      ? "/me/membership"
      : user?.role === "admin"
        ? "/admin/students/new"
        : "/register";

  const statusMeta =
    live.status === "live"
      ? {
          label: "به‌روزرسانی زنده",
          tone: "green" as const,
          dot: "bg-cypress-soft",
        }
      : live.status === "connecting"
        ? {
            label: "در حال اتصال",
            tone: "amber" as const,
            dot: "bg-warning-300",
          }
        : { label: "اتصال مجدد…", tone: "slate" as const, dot: "bg-navy-200" };
  const statusOptions = ["به‌روزرسانی زنده", "در حال اتصال", "اتصال مجدد…"];

  const activeHalls = SEAT_HALLS.filter(
    (hall) => (hallCounts[hall.id] ?? 0) > 0,
  ).length;
  const heroStats = [
    { label: "نفر در سالن ها حاضر هستند", value: presentNow },
    { label: "صندلی فعال", value: seatMap.occupied.length },
    { label: "سالن فعال", value: activeHalls },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-ink-100">
      <header className="no-print relative isolate overflow-hidden bg-navy pt-[env(safe-area-inset-top)] text-white">
        {/* Shamseh lattice: the same quiet 8-point star tiling as the hero. */}
        <div
          aria-hidden="true"
          className="sarv-stars pointer-events-none absolute inset-0 opacity-[0.05]"
        />
        <div className="relative mx-auto flex min-w-0 flex-nowrap items-center gap-2 px-[clamp(0.5rem,2.6vw,0.75rem)] py-2.5 sm:max-w-[96rem] sm:gap-3 sm:px-5">
          <BrandLogo
            compact
            smallText
            light
            className="sm:hidden"
            imgClassName="h-[clamp(2.25rem,10vw,2.75rem)]"
          />
          <BrandLogo
            light
            subtitle={campName}
            className="hidden sm:flex"
            imgClassName="h-14"
          />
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
                      : user.membershipExpired
                        ? "اعتبار تمام شده"
                        : "در انتظار تایید"
                }
              />
            ) : (
              <>
                <Link
                  to="/login"
                  aria-label="ورود به حساب کاربری"
                  className={buttonClass({
                    size: "sm",
                    className:
                      "mobile-control h-11 w-11 justify-center gap-1.5 bg-white! px-0 text-[#0b2d5b]! hover:bg-navy-50! active:bg-navy-100! sm:h-9 sm:w-auto sm:px-3.5",
                  })}
                >
                  <Icon name="login" className="mobile-control-icon h-4 w-4" />
                  <span className="hidden sm:inline">ورود به حساب کاربری</span>
                </Link>
                <Link
                  to="/register"
                  aria-label="ثبت نام"
                  className={buttonClass({
                    size: "sm",
                    className:
                      "mobile-control h-11 w-11 justify-center gap-1.5 border border-white/25 bg-transparent! px-0 text-white! hover:bg-white/10! sm:h-9 sm:w-auto sm:px-3.5",
                  })}
                >
                  <Icon
                    name="user-plus"
                    className="mobile-control-icon h-4 w-4"
                  />
                  <span className="hidden sm:inline">ثبت نام</span>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[96rem] flex-1 px-3 pb-10 pt-5 sm:px-5 sm:pt-6">
        <MessageBanners messages={messages} />

        {/* ── Live hero: fixed brand navy with the shamseh lattice ──────── */}
        <section className="relative isolate overflow-hidden rounded-2xl bg-navy text-white">
          <div
            aria-hidden="true"
            className="sarv-stars pointer-events-none absolute inset-0 opacity-[0.05]"
          />
          <HeroSnow />

          {/* Mobile hero: the same sequence in a shorter, lighter run with no
              pointer spotlight. */}
          <div className="relative z-10 lg:hidden">
            <HeroIntro
              compact
              spotlight={false}
              className="px-5! py-8! sm:px-10! sm:py-10!"
              eyebrowClassName="mb-0! w-full"
              eyebrow={
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-navy-800 px-3 py-1.5 text-[0.6875rem] font-semibold text-navy-100">
                    <span
                      className={cn(
                        "live-dot h-1.5 w-1.5 rounded-full",
                        statusMeta.dot,
                      )}
                    />
                    <TextSwap
                      value={statusMeta.label}
                      options={statusOptions}
                      align="start"
                    />
                  </span>
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-navy-100">
                    <Icon
                      name="calendar"
                      className="h-4 w-4 text-cypress-soft"
                    />
                    {formatJalali(live.date, "weekday")}
                  </span>
                </div>
              }
              title={[
                <span
                  key="count"
                  className="inline-flex items-baseline justify-center tabular"
                >
                  <AnimatedNumber value={live.rows.length} />
                </span>,
              ]}
              titleClassName="mt-8! text-[4rem]! leading-none! sm:text-[5.5rem]!"
              description="نفر امروز در کمپ مطالعاتی حاضر بودند"
              descriptionClassName="mt-4! text-sm! font-medium! leading-6! text-navy-100"
              actions={
                <>
                  <FillButton
                    asChild
                    variant="ghost"
                    size="md"
                    className="h-11! w-full! gap-2! rounded-[10px]! bg-white! px-3! text-sm! font-bold! text-[#0b2d5b]! hover:bg-white! hover:text-[#0b2d5b]! sm:w-44! sm:px-5!"
                    fillClassName="bg-brand-700!"
                    activeTextClassName="text-white!"
                  >
                    <Link to={attendanceHref} className="gap-2">
                      <Icon name="clock" className="h-4 w-4" />
                      ثبت حضور
                    </Link>
                  </FillButton>
                  <FillButton
                    asChild
                    variant="ghost"
                    size="md"
                    className="h-11! w-full! gap-2! rounded-[10px]! border! border-white/25! bg-transparent! px-3! text-sm! font-semibold! text-white! hover:bg-transparent! hover:text-white! sm:w-44! sm:px-5!"
                    fillClassName="bg-white!"
                    activeTextClassName="text-[#0b2d5b]"
                  >
                    <Link to={registerHref} className="gap-2">
                      <Icon name="user-plus" className="h-4 w-4" />
                      ثبت نام
                    </Link>
                  </FillButton>
                </>
              }
              actionsClassName="mt-8! grid! w-full! grid-cols-2! gap-2! sm:flex! sm:flex-wrap! sm:items-center! sm:justify-center! sm:gap-3!"
              footer={
                <div className="relative mx-auto grid max-w-xl grid-cols-3 gap-2 sm:gap-3">
                  {heroStats.map((item) => (
                    <div
                      key={item.label}
                      className="rounded-xl border border-white/10 bg-navy-800 px-2 py-3 text-center"
                    >
                      <p className="text-lg font-bold tabular text-white sm:text-2xl">
                        {toPersianDigits(item.value)}
                      </p>
                      <p className="mt-1 text-[0.6875rem] leading-4 text-navy-200">
                        {item.label}
                      </p>
                    </div>
                  ))}
                </div>
              }
              style={
                {
                  "--hero-grid-color": "rgba(255,255,255,0.06)",
                } as CSSProperties
              }
            />
          </div>

          {/* Desktop hero: assembles in sequence without a pointer spotlight. */}
          <div className="relative z-10 hidden lg:block">
            <HeroIntro
              spotlight={false}
              className="px-10! py-12!"
              eyebrow={
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-navy-800 px-3 py-1.5 text-[0.6875rem] font-semibold text-navy-100">
                    <span
                      className={cn(
                        "live-dot h-1.5 w-1.5 rounded-full",
                        statusMeta.dot,
                      )}
                    />
                    <TextSwap
                      value={statusMeta.label}
                      options={statusOptions}
                      align="start"
                    />
                  </span>
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-navy-100">
                    <Icon
                      name="calendar"
                      className="h-4 w-4 text-cypress-soft"
                    />
                    {formatJalali(live.date, "weekday")}
                  </span>
                </div>
              }
              title={[
                <span
                  key="count"
                  className="inline-flex items-baseline justify-center"
                >
                  <AnimatedNumber value={live.rows.length} />
                </span>,
              ]}
              titleClassName="text-[5.5rem]! leading-none!"
              description="نفر امروز در کمپ مطالعاتی حاضر بودند"
              descriptionClassName="text-navy-100"
              actions={
                <>
                  <FillButton
                    asChild
                    variant="ghost"
                    size="md"
                    className="h-11! w-44! gap-2! rounded-[10px]! bg-white! px-5! text-sm! font-bold! text-[#0b2d5b]! hover:bg-white! hover:text-[#0b2d5b]!"
                    fillClassName="bg-brand-700!"
                    activeTextClassName="text-white!"
                  >
                    <Link to={attendanceHref} className="gap-2">
                      <Icon name="clock" className="h-4 w-4" />
                      ثبت حضور
                    </Link>
                  </FillButton>
                  <FillButton
                    asChild
                    variant="ghost"
                    size="md"
                    className="h-11! w-44! rounded-[10px]! border! border-white/25! bg-transparent! px-5! text-sm! font-semibold! text-white! hover:bg-transparent! hover:text-white!"
                    fillClassName="bg-white!"
                    activeTextClassName="text-[#0b2d5b]"
                  >
                    <Link to={registerHref} className="gap-2">
                      <Icon name="user-plus" className="h-4 w-4" />
                      ثبت نام
                    </Link>
                  </FillButton>
                </>
              }
              footer={
                <div className="relative mx-auto grid max-w-xl grid-cols-3 gap-3">
                  {heroStats.map((item) => (
                    <div
                      key={item.label}
                      className="rounded-xl border border-white/10 bg-navy-800 px-2 py-3 text-center"
                    >
                      <p className="text-2xl font-bold tabular text-white">
                        {toPersianDigits(item.value)}
                      </p>
                      <p className="mt-1 text-[0.6875rem] leading-4 text-navy-200">
                        {item.label}
                      </p>
                    </div>
                  ))}
                </div>
              }
              style={
                {
                  "--hero-grid-color": "rgba(255,255,255,0.07)",
                  "--hero-spot-color": "rgba(255,255,255,0.16)",
                } as CSSProperties
              }
            />
          </div>
        </section>

        {/* ── Today's attendance list (toggled from admin settings) ────── */}
        {showAttendance ? (
          <Card className="mt-5 overflow-hidden">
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
            <PublicAttendanceTable
              rows={live.rows}
              timeZone={live.timeZone}
              seatHref={(seatNo) => `#seat-${seatNo}`}
            />
          </Card>
        ) : null}

        {/* ── Seat layout (toggled from admin settings) ─────────────────── */}
        {showSeats ? (
          <Card className="mt-5 overflow-hidden">
            <HomeSectionHeader
              title="چیدمان صندلی‌های سالن"
              icon="seat"
              action={
                <Badge tone="slate">
                  {toPersianDigits(seatMap.occupied.length)} صندلی فعال
                </Badge>
              }
            />
            <div className="bg-ink-50 p-3 sm:p-6">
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
          </Card>
        ) : null}

        {/* ── Camp introduction ─────────────────────────────────────────── */}
        {campIntroBoxes.length > 0 || galleryItems.length > 0 ? (
          <Card className="mt-5 overflow-hidden">
            <HomeSectionHeader
              title="معرفی کمپ مطالعاتی"
              description="آشنایی با امکانات و فضای کمپ"
              icon="spark"
            />
            {campIntroBoxes.length > 0 ? (
              <div className="flex flex-wrap gap-3 p-4 sm:p-6">
                {campIntroBoxes.map((box) => (
                  <div
                    key={box.id}
                    className={cn(
                      "rounded-xl border border-ink-200 bg-card p-4 transition-colors hover:border-brand-200 hover:bg-brand-50/40",
                      campIntroBoxWidthClass(box),
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cypress-50 text-cypress-700 ring-1 ring-inset ring-cypress-100">
                        <Icon name="check" className="h-3 w-3" />
                      </span>
                      <p className="min-w-0 text-[0.8125rem] font-bold leading-6 text-ink-900">
                        {box.title}
                      </p>
                    </div>
                    <p className="mt-2 text-xs leading-6 text-ink-500">
                      {box.description}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}
            {galleryItems.length > 0 ? (
              <div
                className={cn(
                  "p-4 sm:p-6",
                  campIntroBoxes.length > 0 && "border-t border-ink-100",
                )}
              >
                <Carousel
                  ariaLabel="تصاویر کمپ مطالعاتی"
                  className="mx-auto max-w-3xl"
                >
                  {galleryItems.map((image) => (
                    <figure
                      key={image.id}
                      className="overflow-hidden rounded-xl border border-ink-200 bg-card shadow-card"
                    >
                      <div className="aspect-video bg-ink-100">
                        <img
                          src={image.src}
                          alt={image.alt}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                      </div>
                      {image.title ? (
                        <figcaption className="px-4 py-3 text-center text-xs leading-6 text-ink-600">
                          {image.title}
                        </figcaption>
                      ) : null}
                    </figure>
                  ))}
                </Carousel>
              </div>
            ) : null}
          </Card>
        ) : null}
      </main>
    </div>
  );
}
