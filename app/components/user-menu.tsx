import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { Alert, Button, Field, Input, Modal, Textarea } from "./ui";
import { cn } from "./ui/cn";
import { Icon } from "./icons";
import { LogoutButton } from "./logout-button";
import { ThemeMenuItem } from "./theme-toggle";
import { Portal, useDismissable, useFloatingPosition } from "./ui/overlay";

/**
 * Profile dropdown shown instead of separate "my panel" and "logout" buttons.
 *
 * The menu is rendered through a portal into `#overlay-root` and positioned
 * with viewport coordinates, so it is never clipped by the header band and
 * always sits above page content at the centralized dropdown layer.
 */
export function UserMenu({
  role,
  name,
  meta,
  onHelp,
  className,
}: {
  role: "admin" | "student";
  name: string;
  /** Secondary line in the menu header, e.g. the seat number. */
  meta?: string | null;
  /** Starts the guided tour; the item is hidden when no tour is available. */
  onHelp?: () => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportSubject, setReportSubject] = useState("");
  const [reportBody, setReportBody] = useState("");
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportSent, setReportSent] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const triggerId = useId();
  const { pathname } = useLocation();

  const isAdmin = role === "admin";
  const initials = isAdmin
    ? name.trim().charAt(0)
    : name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part.charAt(0))
        .join("");
  const dashboardHref = isAdmin ? "/admin" : "/me";
  const dashboardLabel = isAdmin ? "داشبورد مدیریت" : "داشبورد";

  const close = useCallback(() => setOpen(false), []);

  const openReportModal = useCallback(() => {
    setReportError(null);
    setReportSent(false);
    setReportSubject("");
    setReportBody("");
    setReportOpen(true);
  }, []);

  const closeReportModal = useCallback(() => {
    if (reportBusy) return;
    setReportOpen(false);
    setReportError(null);
  }, [reportBusy]);

  async function submitReport() {
    const subject = reportSubject.trim();
    const body = reportBody.trim();
    if (subject.length < 3 || body.length < 5 || reportBusy) return;
    setReportBusy(true);
    setReportError(null);
    try {
      const response = await fetch("/api/issue-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, body }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setReportError(
          data?.error ?? "ارسال گزارش با خطا مواجه شد؛ دوباره تلاش کنید.",
        );
        return;
      }
      setReportSent(true);
      setReportSubject("");
      setReportBody("");
    } catch {
      setReportError("ارتباط با سرور برقرار نشد؛ دوباره تلاش کنید.");
    } finally {
      setReportBusy(false);
    }
  }

  useDismissable({
    open,
    onClose: close,
    triggerRef,
    floatingRef: menuRef,
  });

  const position = useFloatingPosition({
    open,
    triggerRef,
    floatingRef: menuRef,
    offset: 8,
    // Align the menu's inline-end (left in RTL) edge with the account button,
    // so the dropdown lines up with the left edge of the name box.
    align: "end",
    estimatedHeight: 280,
  });

  // Navigating away must not leave an open menu behind.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // The guided tour opens the menu on its account step and closes it again
  // when moving to the next step or ending the tour.
  useEffect(() => {
    const openForTour = () => setOpen(true);
    const closeForTour = () => setOpen(false);
    window.addEventListener("onlook-tour-open-user-menu", openForTour);
    window.addEventListener("onlook-tour-close-user-menu", closeForTour);
    return () => {
      window.removeEventListener("onlook-tour-open-user-menu", openForTour);
      window.removeEventListener("onlook-tour-close-user-menu", closeForTour);
    };
  }, []);

  // Opening moves focus into the menu (WAI-ARIA menu button pattern).
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      const first = menuRef.current?.querySelector<HTMLElement>(
        '[role="menuitem"]:not([disabled])',
      );
      first?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  function onMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled])',
      ) ?? [],
    );
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLElement);

    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(index + 1 + items.length) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === "Tab") {
      // Tabbing out of the menu dismisses it; focus continues naturally.
      setOpen(false);
    }
  }

  return (
    <div
      ref={rootRef}
      className={cn("relative shrink-0", className)}
      data-tour-id="header-user"
    >
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`حساب کاربری ${name}`}
        className={cn(
          "mobile-control-h flex max-w-[min(12rem,52vw)] items-center gap-[clamp(0.35rem,1.6vw,0.5rem)] rounded-lg border py-1 pe-[clamp(0.45rem,2vw,0.6rem)] ps-[clamp(0.3rem,1.3vw,0.4rem)] text-[clamp(0.6875rem,3.2vw,0.75rem)] font-semibold transition-colors sm:h-9 sm:max-w-[12rem] sm:gap-2 sm:pe-2 sm:ps-1 sm:text-xs",
          open
            ? "border-brand-300 bg-brand-50 text-brand-800"
            : "border-ink-200 bg-card text-ink-700 hover:border-ink-300 hover:bg-ink-50",
        )}
      >
        {/* Initials are drawn by CSS so the visible label only contains the
            account name (which the accessible name includes). */}
        <span
          aria-hidden="true"
          data-initials={initials}
          className="user-initials flex h-[clamp(1.5rem,7vw,1.75rem)] w-[clamp(1.5rem,7vw,1.75rem)] shrink-0 items-center justify-center rounded-md bg-brand-700 text-[clamp(0.625rem,2.8vw,0.6875rem)] font-bold text-white sm:h-7 sm:w-7 sm:text-[0.6875rem]"
        />
        <span className="hidden truncate min-[400px]:block">{name}</span>
        <Icon
          name="chevron-down"
          className={cn(
            "h-[clamp(0.75rem,3.4vw,0.875rem)] w-[clamp(0.75rem,3.4vw,0.875rem)] shrink-0 text-ink-500 transition-transform sm:h-3.5 sm:w-3.5",
            open && "rotate-180",
          )}
        />
      </button>

      {open ? (
        <Portal>
          <div
            ref={menuRef}
            id={menuId}
            data-tour-id="header-user-menu"
            role="menu"
            aria-labelledby={triggerId}
            aria-label="حساب کاربری"
            dir="rtl"
            onKeyDown={onMenuKeyDown}
            style={position ?? { position: "fixed", top: -9999, left: -9999 }}
            className="fade-in z-dropdown max-h-[min(70dvh,26rem)] w-[clamp(11rem,46vw,14rem)] overflow-y-auto overscroll-contain rounded-xl border border-ink-200 bg-popover p-[clamp(0.3rem,1.4vw,0.375rem)] text-[clamp(0.71875rem,3.2vw,0.8125rem)] text-popover-foreground shadow-pop sm:w-64 sm:p-1.5 sm:text-xs"
          >
            <div className="flex items-center gap-[0.65em] rounded-lg bg-ink-50 px-[0.7em] py-[0.55em]">
              <span className="flex h-[2.3em] w-[2.3em] shrink-0 items-center justify-center rounded-lg bg-brand-700 text-[0.86em] font-bold text-white">
                {initials}
              </span>
              <div className="min-w-0">
                <p className="truncate font-bold text-ink-900">{name}</p>
                <p className="mt-0.5 truncate text-[0.84em] text-ink-500">
                  {meta ?? (isAdmin ? "پنل مدیریت" : "پنل اعضا")}
                </p>
              </div>
            </div>
            <div aria-hidden="true" className="my-[0.45em] h-px bg-ink-200" />
            <Link
              role="menuitem"
              to={dashboardHref}
              onClick={() => setOpen(false)}
              className="flex min-h-[3.1em] items-center gap-[0.65em] rounded-lg px-[0.8em] py-[0.5em] font-semibold outline-none transition-colors sm:min-h-0 sm:px-2.5 sm:py-2 text-ink-700 hover:bg-brand-50 hover:text-brand-800 focus-visible:bg-brand-50 focus-visible:text-brand-800"
            >
              <Icon
                name="home"
                className="h-[1.25em] w-[1.25em] text-ink-500"
              />
              {dashboardLabel}
            </Link>
            <div aria-hidden="true" className="my-[0.45em] h-px bg-ink-200" />
            <ThemeMenuItem />
            {onHelp ? (
              <button
                type="button"
                role="menuitem"
                data-tour-id="help-button"
                onClick={() => {
                  setOpen(false);
                  onHelp();
                }}
                className="flex min-h-[3.1em] w-full items-center gap-[0.65em] rounded-lg px-[0.8em] py-[0.5em] font-semibold text-ink-700 outline-none transition-colors hover:bg-brand-50 hover:text-brand-800 focus-visible:bg-brand-50 focus-visible:text-brand-800 sm:min-h-0 sm:px-2.5 sm:py-2"
              >
                <Icon
                  name="info"
                  className="h-[1.25em] w-[1.25em] text-ink-500"
                />
                راهنمای پنل
              </button>
            ) : null}
            <div aria-hidden="true" className="my-[0.45em] h-px bg-ink-200" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                openReportModal();
              }}
              className="flex min-h-[3.1em] w-full items-center gap-[0.65em] rounded-lg px-[0.8em] py-[0.5em] font-semibold text-danger-700 outline-none transition-colors hover:bg-danger-50 focus-visible:bg-danger-50 sm:min-h-0 sm:px-2.5 sm:py-2"
            >
              <Icon
                name="danger"
                className="h-[1.4em] w-[1.4em] text-danger-600"
              />
              گزارش مشکل
            </button>
            <div aria-hidden="true" className="my-[0.45em] h-px bg-ink-200" />
            <LogoutButton
              buttonClassName="flex min-h-[3.1em] w-full items-center gap-[0.65em] whitespace-nowrap rounded-lg border-0 bg-transparent px-[0.8em] py-[0.5em] font-semibold text-ink-700 outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600 sm:min-h-0 sm:px-2.5 sm:py-2"
              label="خروج از حساب کاربری"
            />
          </div>
        </Portal>
      ) : null}

      <Modal
        open={reportOpen}
        onClose={closeReportModal}
        busy={reportBusy}
        title="گزارش مشکل"
        description="ارسال مستقیم به بخش فنی و توسعه‌دهنده"
        footer={
          reportSent ? (
            <Button type="button" icon="check" onClick={closeReportModal}>
              بستن
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={closeReportModal}
                disabled={reportBusy}
              >
                انصراف
              </Button>
              <Button
                type="button"
                icon="send"
                loading={reportBusy}
                disabled={
                  reportBusy ||
                  reportSubject.trim().length < 3 ||
                  reportBody.trim().length < 5
                }
                onClick={() => void submitReport()}
              >
                ارسال گزارش
              </Button>
            </>
          )
        }
      >
        {reportSent ? (
          <Alert tone="success" title="گزارش شما ثبت شد">
            پیام شما برای بخش فنی و توسعه‌دهنده ارسال شد. سپاس از کمک شما به
            بهتر شدن سامانه.
          </Alert>
        ) : (
          <div className="space-y-3.5">
            <Alert tone="info">
              اگر با مشکل فنی روبه‌رو شده‌اید یا ایده‌ای برای بهتر شدن سامانه
              دارید، آن را اینجا بنویسید؛ پیام شما مستقیماً برای بخش فنی
              (توسعه‌دهنده) ارسال می‌شود.
            </Alert>
            {reportError ? <Alert tone="error">{reportError}</Alert> : null}
            <Field label="موضوع" htmlFor="issue-report-subject" required>
              <Input
                id="issue-report-subject"
                value={reportSubject}
                onChange={(event) => setReportSubject(event.target.value)}
                placeholder="مثلاً خطا در ثبت خروج"
                maxLength={120}
                autoComplete="off"
              />
            </Field>
            <Field
              label="توضیحات"
              htmlFor="issue-report-body"
              required
              hint="هرچه دقیق‌تر توضیح دهید، بررسی سریع‌تر انجام می‌شود."
            >
              <Textarea
                id="issue-report-body"
                value={reportBody}
                onChange={(event) => setReportBody(event.target.value)}
                placeholder="مشکل یا ایده خود را با جزئیات بنویسید…"
                rows={5}
                maxLength={2000}
              />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
