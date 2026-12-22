"use client";

import { useState, type InputHTMLAttributes } from "react";
import { Icon } from "~/components/icons";
import { cn } from "./cn";
import { controlClass } from "./field";

const LEVEL_LABELS = ["", "ضعیف", "متوسط", "قوی", "عالی"];

/** 0–4 strength score from length, mixed case, digits and symbols. */
export function passwordStrength(value: string): number {
  let score = 0;
  if (value.length >= 8) score += 1;
  if (value.length >= 12) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value) && /[^A-Za-z0-9]/.test(value)) score += 1;
  return value ? Math.max(1, score) : 0;
}

export interface PasswordInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  /** Show the Persian strength meter under the field. */
  strength?: boolean;
}

/**
 * رمز عبور (adapted from vibefarsi.ir/components/password-input).
 * Always LTR so characters appear in typing order, with a show/hide toggle and
 * an optional strength meter for newly chosen passwords.
 */
export function PasswordInput({
  strength = false,
  className,
  onChange,
  value,
  defaultValue,
  ...props
}: PasswordInputProps) {
  const [show, setShow] = useState(false);
  const [typed, setTyped] = useState(String(value ?? defaultValue ?? ""));
  const current = value !== undefined ? String(value) : typed;
  const level = strength ? passwordStrength(current) : 0;
  const barTone =
    level <= 1
      ? "bg-danger-500"
      : level === 2
        ? "bg-warning-500"
        : "bg-success-600";

  return (
    <div className="space-y-2">
      <div dir="ltr" className="relative">
        <input
          type={show ? "text" : "password"}
          autoComplete="new-password"
          value={value}
          defaultValue={defaultValue}
          onChange={(event) => {
            setTyped(event.target.value);
            onChange?.(event);
          }}
          className={cn(controlClass, "pe-11 text-left", className)}
          {...props}
        />
        <button
          type="button"
          onClick={() => setShow((prev) => !prev)}
          aria-label={show ? "پنهان کردن رمز" : "نمایش رمز"}
          aria-pressed={show}
          className="absolute end-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-ink-100 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-cypress-600"
        >
          <Icon name={show ? "eye-off" : "eye"} className="h-4 w-4" />
        </button>
      </div>
      {strength ? (
        <div className="space-y-1" aria-live="polite">
          <div className="flex gap-1" aria-hidden="true">
            {[1, 2, 3, 4].map((step) => (
              <span
                key={step}
                className={cn(
                  "h-1 flex-1 rounded-full transition-colors duration-200",
                  step <= level ? barTone : "bg-ink-200",
                )}
              />
            ))}
          </div>
          <p className="text-[0.6875rem] text-ink-500">
            {level
              ? `قدرت رمز: ${LEVEL_LABELS[level]}`
              : "حداقل ۸ کاراکتر، با حرف بزرگ، عدد و نماد"}
          </p>
        </div>
      ) : null}
    </div>
  );
}
