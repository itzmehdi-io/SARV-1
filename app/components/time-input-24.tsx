import { useEffect, useRef, useState } from "react";
import { toAsciiDigits, toPersianDigits } from "~/shared/persian";

/** بزرگ‌ترین مقدار مجاز برای بخش ساعت (۲۴ یعنی پایان روز). */
export const MAX_CLOCK_HOUR = 24;
export const MAX_CLOCK_MINUTE = 59;

function split(value: string): [string, string] {
  const [hour = "", minute = ""] = (value || "").split(":");
  return [
    hour.replace(/\D/g, "").slice(0, 2),
    minute.replace(/\D/g, "").slice(0, 2),
  ];
}

function pad(value: string): string {
  return value.padStart(2, "0");
}

/** فقط رقم می‌پذیرد و مقدار را از سقف تعیین‌شده بیشتر نمی‌کند. */
function sanitize(raw: string, max: number): string {
  const digits = toAsciiDigits(raw).replace(/\D/g, "").slice(0, 2);
  if (!digits) return "";
  return Number(digits) > max ? String(max) : digits;
}

function normalize(value: string): string {
  const [hour, minute] = split(value);
  const nextHour = hour === "" ? "00" : pad(hour);
  const nextMinute = nextHour === "24" ? "00" : minute === "" ? "00" : pad(minute);
  return `${nextHour}:${nextMinute}`;
}

const inputClass =
  "w-7 rounded-md bg-transparent text-center text-sm font-bold tabular text-ink-800 outline-none placeholder:font-medium placeholder:text-ink-500 disabled:text-ink-500";

/**
 * ورودی ساعت ۲۴ ساعته و فشرده.
 * دو کادر عددی (ساعت و دقیقه) که با کیبورد پر می‌شوند؛ ساعت بین ۰ تا ۲۴ و دقیقه بین ۰ تا ۵۹.
 * با پر شدن دو رقم ساعت، فوکوس خودکار به دقیقه می‌رود.
 */
export function TimeInput24({
  value,
  onChange,
  id,
  name,
  disabled,
  ariaLabel = "ساعت",
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  /** When set, a hidden input posts the current "HH:MM" value inside a form. */
  name?: string;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const [hour, setHour] = useState(() => split(value)[0]);
  const [minute, setMinute] = useState(() => split(value)[1]);
  const lastEmitted = useRef(value);
  const hourValue = useRef(hour);
  const minuteValue = useRef(minute);
  const minuteRef = useRef<HTMLInputElement | null>(null);

  const setParts = (nextHour: string, nextMinute: string) => {
    hourValue.current = nextHour;
    minuteValue.current = nextHour === "24" ? "00" : nextMinute;
    setHour(nextHour);
    setMinute(nextHour === "24" ? "00" : nextMinute);
  };

  // همگام‌سازی با تغییر مقدار از بیرون (مثلاً «افزودن خروج» یا بازنشانی فرم).
  useEffect(() => {
    if (value === lastEmitted.current) return;
    const [nextHour, nextMinute] = split(value);
    setParts(nextHour, nextHour === "24" ? "00" : nextMinute);
    lastEmitted.current = value;
  }, [value]);

  const commit = (nextHour: string, nextMinute: string) => {
    const safeMinute = nextHour === "24" ? "00" : nextMinute;
    const next = normalize(`${nextHour}:${safeMinute}`);
    lastEmitted.current = next;
    onChange(next);
  };

  const changeHour = (raw: string) => {
    if (raw.includes(":")) {
      // چسباندن یک زمان کامل مثل «14:30»
      const [rawHour, rawMinute] = raw.split(":");
      const nextHour = sanitize(rawHour ?? "", MAX_CLOCK_HOUR);
      const nextMinute =
        nextHour === "24"
          ? "00"
          : sanitize(rawMinute ?? "", MAX_CLOCK_MINUTE);
      setParts(nextHour, nextMinute);
      commit(nextHour, nextMinute);
      return;
    }

    const nextHour = sanitize(raw, MAX_CLOCK_HOUR);
    const nextMinute =
      nextHour === "24" ? "00" : minuteValue.current;
    setParts(nextHour, nextMinute);
    commit(nextHour, nextMinute);

    if (nextHour.length === 2 && nextHour !== "24") {
      minuteRef.current?.focus();
      minuteRef.current?.select();
    }
  };

  const changeMinute = (raw: string) => {
    if (hourValue.current === "24") return;
    const nextMinute = sanitize(raw, MAX_CLOCK_MINUTE);
    setParts(hourValue.current, nextMinute);
    commit(hourValue.current, nextMinute);
  };

  const blurHour = (raw: string) => {
    const nextHour = pad(sanitize(raw, MAX_CLOCK_HOUR) || "00");
    const nextMinute =
      nextHour === "24"
        ? "00"
        : minuteValue.current === ""
          ? "00"
          : pad(minuteValue.current);
    setParts(nextHour, nextMinute);
    commit(nextHour, nextMinute);
  };

  const blurMinute = (raw: string) => {
    const currentHour =
      hourValue.current === "" ? "00" : pad(hourValue.current);
    if (currentHour === "24") {
      setParts("24", "00");
      commit("24", "00");
      return;
    }
    const nextMinute = pad(sanitize(raw, MAX_CLOCK_MINUTE) || "00");
    setParts(currentHour, nextMinute);
    commit(currentHour, nextMinute);
  };

  return (
    <div
      dir="ltr"
      role="group"
      aria-label={ariaLabel}
      className="inline-flex items-center gap-0.5 rounded-xl border border-ink-300 bg-card px-1.5 py-1 shadow-sm transition focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/10"
    >
      {name ? (
        <input type="hidden" name={name} value={normalize(value)} />
      ) : null}
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        pattern="[0-9۰-۹٠-٩]*"
        maxLength={2}
        value={toPersianDigits(hour)}
        placeholder="۰۰"
        disabled={disabled}
        aria-label={`${ariaLabel} — ساعت (۰ تا ۲۴)`}
        onChange={(event) => changeHour(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={(event) => blurHour(event.target.value)}
        className={inputClass}
      />
      <span aria-hidden="true" className="text-sm font-bold text-ink-500">
        :
      </span>
      <input
        ref={minuteRef}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        pattern="[0-9۰-۹٠-٩]*"
        maxLength={2}
        value={toPersianDigits(minute)}
        placeholder="۰۰"
        disabled={disabled || hour === "24"}
        aria-label={`${ariaLabel} — دقیقه (۰ تا ۵۹)`}
        onChange={(event) => changeMinute(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={(event) => blurMinute(event.target.value)}
        className={inputClass}
      />
    </div>
  );
}
