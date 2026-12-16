import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { toPersianDigits } from "~/shared/persian";
import { cn } from "./ui/cn";
import { Icon } from "./icons";
import { LogoutButton } from "./logout-button";

/**
 * Profile dropdown shown instead of separate "my panel" and "logout" buttons.
 *
 * The member's (or admin's) name is the only account entry point: clicking it
 * opens a small menu with the dashboard and a logout item. It is used by the
 * public home header and by the portal shell, so both screens behave the same.
 */
export function UserMenu({
  role,
  name,
  meta,
  className,
}: {
  role: "admin" | "student";
  name: string;
  /** Secondary line in the menu header, e.g. the seat number. */
  meta?: string | null;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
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

  // Navigating away must not leave an open menu behind.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn("relative shrink-0", className)} data-tour-id="header-user">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`حساب کاربری ${name}`}
        className="flex h-9 max-w-[11rem] items-center gap-1.5 rounded-full border border-ink-200 bg-white py-1 pe-2 ps-1 text-[11px] font-semibold text-ink-700 transition hover:border-brand-300 hover:bg-brand-50/70 hover:text-brand-800"
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-700 text-[10px] font-bold text-white">
          {initials}
        </span>
        <span className="hidden truncate min-[400px]:block">{name}</span>
        <Icon
          name="chevron-down"
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-ink-400 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="حساب کاربری"
          className="absolute end-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-xl border border-ink-200 bg-white p-1.5 shadow-[0_24px_60px_-28px_rgba(15,23,42,0.45)]"
        >
          <div className="px-2.5 pb-2 pt-1.5">
            <p className="truncate text-[11px] font-extrabold text-ink-900">{name}</p>
            <p className="mt-0.5 truncate text-[10px] text-ink-400">
              {meta ?? (isAdmin ? "پنل مدیریت" : "پنل اعضا")}
            </p>
          </div>
          <div aria-hidden="true" className="my-1 h-px bg-ink-100" />
          <Link
            role="menuitem"
            to={dashboardHref}
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-ink-700 transition hover:bg-brand-50 hover:text-brand-800"
          >
            <Icon name="home" className="h-4 w-4 text-ink-400" />
            {dashboardLabel}
          </Link>
          <LogoutButton
            buttonClassName="h-auto w-full justify-start gap-2 rounded-lg border-0 bg-transparent px-2.5 py-2 text-xs font-semibold text-ink-700 hover:bg-rose-50 hover:text-rose-700"
            label="خروج از حساب کاربری"
          />
        </div>
      ) : null}
    </div>
  );
}
