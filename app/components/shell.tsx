import type { ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigation } from "react-router";
import type { SessionUser } from "~/shared/types";
import { formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { cn } from "./ui";
import { Icon, type IconName } from "./icons";
import { BrandMark } from "./brand-mark";
import { ThemeToggle } from "./theme-toggle";
import { useOnboarding } from "./onboarding/provider";

export function BrandLogo({
  compact = false,
  light = false,
  smallText = false,
  className,
}: {
  compact?: boolean;
  light?: boolean;
  smallText?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <span
        className={cn(
          "relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand-700 text-white ring-1 ring-brand-800/20",
          compact ? "h-12 w-12" : "h-14 w-14",
        )}
      >
        <BrandMark
          className={cn("relative", compact ? "h-8 w-8" : "h-9 w-9")}
        />
      </span>
      {compact && !smallText ? null : (
        <span className="min-w-0 leading-tight">
          <span
            className={cn(
              "block font-extrabold",
              compact ? "truncate text-[13px] leading-4" : "text-sm",
              light ? "text-white" : "text-ink-900",
            )}
          >
            سامانه هوشمند حضور و غیاب
          </span>
          <span
            className={cn(
              "mt-0.5 block font-medium",
              compact ? "truncate text-[10px] leading-4" : "text-[10px] leading-4",
              light ? "text-brand-200" : "text-ink-400",
            )}
          >
            کمپ مطالعاتی دبیرستان شهید دستغیب 1
          </span>
        </span>
      )}
    </span>
  );
}

export type NavItem = {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
  badge?: number;
};

export function PortalShell({
  user,
  nav,
  campName,
  date,
  children,
}: {
  user: SessionUser;
  nav: NavItem[];
  campName: string;
  date?: string;
  children: ReactNode;
}) {
  const isAdmin = user.role === "admin";
  const { pathname } = useLocation();
  const navigation = useNavigation();
  const onboarding = useOnboarding();
  const showDate = Boolean(date) && pathname === "/me/profile";
  return (
    <div className="min-h-screen bg-ink-100">
      {navigation.state !== "idle" ? (
        <div
          role="progressbar"
          aria-label="در حال بارگذاری صفحه"
          className="fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden bg-brand-100"
        >
          <div className="route-progress h-full w-1/2 bg-brand-700" />
        </div>
      ) : null}
      <header className="no-print sticky top-0 z-30 border-b border-ink-200 bg-white">
        <div className="mx-auto flex min-w-0 flex-nowrap items-center gap-2 px-3 py-2.5 sm:max-w-7xl sm:gap-3 sm:px-4" data-tour-id="header-bar">
          <Link to="/" className="shrink-0" aria-label="صفحه اصلی" prefetch="intent">
            <BrandLogo compact />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="flex min-w-0 items-center gap-x-1 overflow-hidden whitespace-nowrap text-[11px] font-bold leading-5 text-ink-800 sm:text-xs">
              <span className="truncate">{campName}</span>
              {showDate ? (
                <>
                  <span className="hidden text-ink-300 sm:inline">|</span>
                  <span className="hidden whitespace-nowrap text-[10px] font-semibold text-ink-500 sm:inline sm:text-[11px]">
                    {formatJalali(date as string, "weekday")}
                  </span>
                </>
              ) : null}
            </p>
            <p className="hidden truncate text-[10px] text-ink-400 sm:block">
              {isAdmin ? "پنل مدیریت" : "پنل اعضا"}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden items-center gap-2 rounded-full bg-ink-100 py-1 pe-3 ps-1 text-[11px] font-semibold text-ink-700 sm:flex" data-tour-id="header-user">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-700 text-[10px] font-bold text-white">
                {user.role === "admin"
                  ? user.displayName.charAt(0)
                  : `${user.firstName.charAt(0)}${user.lastName.charAt(0)}`}
              </span>
              {user.role === "admin"
                ? user.displayName
                : `${user.firstName} ${user.lastName}`}
              {user.role === "student" ? (
                <span className="text-ink-400">
                  {user.seatNo > 0
                    ? `صندلی ${user.seatNo}`
                    : "در انتظار تایید"}
                </span>
              ) : null}
            </span>
            <form method="post" action="/logout">
              <button
                type="submit"
                aria-label="خروج"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-2 text-[11px] font-semibold text-ink-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 sm:px-2.5"
              >
                <Icon name="logout" className="h-4 w-4" />
                <span className="hidden sm:inline">خروج</span>
              </button>
            </form>
            {onboarding ? (
              <button
                type="button"
                onClick={onboarding.start}
                data-tour-id="help-button"
                aria-label="راهنمای پنل"
                title="راهنمای پنل"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-ink-200 bg-white text-ink-600 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
              >
                <Icon name="info" className="h-4 w-4" />
              </button>
            ) : null}
            <ThemeToggle />
          </div>
        </div>

        <nav
          aria-label="منوی اصلی"
          className="nav-scroll mx-auto max-w-7xl overflow-x-auto px-2 pb-1.5"
        >
          <div className="flex min-w-max items-center gap-1">
            {nav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                prefetch="intent"
                data-tour-id={`nav${item.to.replaceAll("/", "-")}`}
                className={({ isActive }) =>
                  cn(
                    "flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold transition sm:text-xs",
                    isActive
                      ? "bg-brand-700 text-white"
                      : "text-ink-500 hover:bg-ink-100 hover:text-ink-800",
                  )
                }
              >
                <Icon name={item.icon} className="h-4 w-4" />
                {item.label}
                {item.badge && item.badge > 0 ? (
                  <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-extrabold leading-none text-ink-900">
                    {toPersianDigits(item.badge)}
                  </span>
                ) : null}
              </NavLink>
            ))}
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5 sm:py-6">{children}</main>

      <footer className="no-print mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-1.5 px-4 pb-6 pt-2 text-center text-[10px] text-ink-400">
        <BrandMark className="h-3 w-3 text-brand-600/60" />
        <span>{campName}</span>
      </footer>
    </div>
  );
}
