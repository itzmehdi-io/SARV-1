import type { ReactNode } from "react";
import { Link } from "react-router";
import { BrandLogo } from "./shell";
import { Icon, type IconName } from "./icons";
import { LogoutButton } from "./logout-button";

const FEATURES: Array<{ icon: IconName; title: string; text: string }> = [
  {
    icon: "clock",
    title: "ثبت سریع حضور",
    text: "ورود و خروج اعضا در چند ثانیه، با محاسبه خودکار مدت حضور.",
  },
  {
    icon: "seat",
    title: "مدیریت صندلی‌ها",
    text: "چهار سالن مطالعه، انتخاب صندلی و جلوگیری از رزرو تکراری.",
  },
  {
    icon: "card",
    title: "کارت عضویت هوشمند",
    text: "کارت چاپی با بارکد دائمی برای ثبت حضور و کنترل اعتبار.",
  },
];

/**
 * Shared two-column layout for the login and registration pages so both screens
 * look and feel the same on every screen size.
 */
export function AuthLayout({
  children,
  wide = false,
  aside = true,
  account = null,
}: {
  children: ReactNode;
  wide?: boolean;
  aside?: boolean;
  /**
   * Set on screens a signed-in member can still reach (e.g. the pending
   * registration step). The header then shows who is signed in and offers a
   * way out of the session instead of stranding them on the page.
   */
  account?: { name: string } | null;
}) {
  // Focused flow (seat + receipt): no marketing panel, the form uses the full
  // available width.
  if (!aside) {
    return (
      <main className="min-h-screen bg-ink-100 px-4 py-8 sm:px-8">
        <div className="mx-auto w-full max-w-[96rem]">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <BrandLogo />
            <div className="flex shrink-0 items-center gap-2">
              {account ? (
                <span className="hidden max-w-[14rem] truncate rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-ink-600 ring-1 ring-ink-200 lg:block">
                  {account.name}
                </span>
              ) : null}
              {account ? (
                <LogoutButton hideLabelOnMobile label="خروج از حساب" />
              ) : null}
              <Link
                to="/"
                className="text-[11px] font-semibold text-brand-700 hover:underline"
              >
                صفحه اصلی
              </Link>
            </div>
          </div>

          <div className="rounded-2xl border border-ink-200 bg-white p-5 shadow-sm shadow-ink-900/[0.04] sm:p-6">
            {children}
          </div>
        </div>
      </main>
    );
  }

  return (
    <div
      className={`min-h-screen bg-ink-100 lg:grid ${
        wide ? "lg:grid-cols-[0.85fr_1.15fr]" : "lg:grid-cols-[1fr_1.1fr]"
      }`}
    >
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-brand-800 via-brand-700 to-[#0f172a] px-10 py-10 text-white lg:flex lg:flex-col lg:justify-between xl:px-14">
        <div
          aria-hidden="true"
          className="dui-glow pointer-events-none absolute -inset-20 opacity-70"
        />
        <div className="relative">
          <BrandLogo light />
        </div>

        <div className="relative max-w-lg py-8">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-brand-50">
            <Icon name="spark" className="h-3.5 w-3.5" />
            سامانه یکپارچه مدیریت کمپ مطالعاتی
          </span>
          <h1 className="mt-4 text-3xl font-black leading-[1.4] xl:text-4xl">
            حضور، عضویت و پرداخت؛
            <br />
            همه در یک سامانه
          </h1>
          <p className="mt-3 max-w-md text-sm leading-7 text-brand-100">
            ثبت ورود و خروج، مدیریت صندلی‌ها، صدور کارت عضویت با بارکد و
            گزارش‌های دقیق — با به‌روزرسانی زنده.
          </p>

          <ul className="mt-7 space-y-2.5">
            {FEATURES.map((item) => (
              <li
                key={item.title}
                className="flex items-start gap-3 rounded-xl bg-white/[0.07] px-3.5 py-3"
              >
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white">
                  <Icon name={item.icon} className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[13px] font-extrabold">{item.title}</p>
                  <p className="mt-0.5 text-[11px] leading-5 text-brand-100/80">
                    {item.text}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-[10px] font-medium text-brand-200/80">
          کمپ مطالعاتی دبیرستان شهید دستغیب ۱ — نسخه تحت وب
        </p>
      </aside>

      <main className="flex min-h-screen flex-col items-center justify-center px-4 py-8 sm:px-8">
        <div className={`w-full ${wide ? "max-w-[36rem]" : "max-w-[27rem]"}`}>
          <div className="mb-5 flex items-center justify-between lg:hidden">
            <BrandLogo />
            <Link
              to="/"
              className="text-[11px] font-semibold text-brand-700 hover:underline"
            >
              صفحه اصلی
            </Link>
          </div>

          <div className="rounded-2xl border border-ink-200 bg-white p-5 shadow-sm shadow-ink-900/[0.04] sm:p-7">
            {children}
          </div>

          <p className="mt-4 text-center text-[10px] leading-5 text-ink-400">
            ورود مدیران نیز از همین صفحه و با نام کاربری مدیریتی انجام می‌شود.
          </p>
        </div>
      </main>
    </div>
  );
}
