"use client";

import { useEffect, useRef } from "react";
import { Button } from "./button";
import { Textarea } from "./field";
import { cn } from "./cn";

export interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  placeholder?: string;
  ariaLabel?: string;
  sendLabel?: string;
  disabled?: boolean;
  loading?: boolean;
  maxLength?: number;
  className?: string;
  textareaClassName?: string;
}

const MAX_HEIGHT = 128;

/**
 * Composer for support conversations. Starts as a single-line field and grows
 * with its content up to a few lines (then scrolls), with an icon-only send
 * button placed beside the field instead of underneath it.
 */
export function ChatComposer({
  value,
  onChange,
  onSend,
  placeholder = "پاسخ‌تان را بنویسید…",
  ariaLabel = "متن پاسخ",
  sendLabel = "ارسال پاسخ",
  disabled,
  loading,
  maxLength = 2000,
  className,
  textareaClassName,
}: ChatComposerProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const canSend = value.trim().length > 0 && !disabled && !loading;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    const next = Math.min(el.scrollHeight, MAX_HEIGHT);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > MAX_HEIGHT ? "auto" : "hidden";
  }, [value]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }
    event.preventDefault();
    if (canSend) onSend();
  }

  return (
    <div className={cn("flex items-end gap-2", className)}>
      <Textarea
        ref={ref}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        rows={1}
        maxLength={maxLength}
        disabled={disabled}
        aria-label={ariaLabel}
        style={{ minHeight: 0, resize: "none" }}
        className={cn(
          "min-h-0 flex-1 resize-none overflow-hidden py-2.5 leading-6",
          textareaClassName,
        )}
      />
      <Button
        type="button"
        size="md"
        icon="send"
        aria-label={sendLabel}
        title={sendLabel}
        loading={loading}
        disabled={!canSend}
        onClick={onSend}
        className="h-11 w-11 shrink-0 px-0"
      />
    </div>
  );
}
