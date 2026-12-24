"use client";

import { useEffect, useRef } from "react";
import { formatFileSize } from "~/lib/format";
import { Icon } from "../icons";
import { Button } from "./button";
import { Textarea } from "./field";
import { Spinner } from "./states";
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
  /** Pending attachments; only their name and size are shown (no preview). */
  attachments?: { id: string; name: string; size: number }[];
  onAddAttachment?: (file: File) => void | Promise<void>;
  onRemoveAttachment?: (id: string) => void;
  attachmentBusy?: boolean;
  attachmentError?: string | null;
}

const MAX_HEIGHT = 128;

/**
 * Composer for support conversations. Starts as a single-line field and grows
 * with its content up to a few lines (then scrolls), with an icon-only send
 * button placed beside the field and a paperclip inside its left edge.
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
  attachments = [],
  onAddAttachment,
  onRemoveAttachment,
  attachmentBusy,
  attachmentError,
}: ChatComposerProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wasLoadingRef = useRef(Boolean(loading));
  const canSend =
    (value.trim().length > 0 || attachments.length > 0) &&
    !disabled &&
    !loading &&
    !attachmentBusy;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    const next = Math.min(el.scrollHeight, MAX_HEIGHT);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > MAX_HEIGHT ? "auto" : "hidden";
  }, [value]);

  // The field is disabled while a reply is in flight, so the browser drops
  // focus during send. Put the caret back in the composer once sending ends
  // (and the field is enabled again) so the member can keep typing.
  useEffect(() => {
    const wasLoading = wasLoadingRef.current;
    wasLoadingRef.current = Boolean(loading);
    if (wasLoading && !loading && !disabled) {
      ref.current?.focus({ preventScroll: true });
    }
  }, [loading, disabled]);

  function handleSend() {
    onSend();
    // Clicking the send button moves focus to it; return focus to the field
    // right away for sends that do not toggle the disabled state.
    window.requestAnimationFrame(() => {
      if (ref.current && !ref.current.disabled) {
        ref.current.focus({ preventScroll: true });
      }
    });
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }
    event.preventDefault();
    if (canSend) handleSend();
  }

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {attachments.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {attachments.map((file) => (
            <span
              key={file.id}
              className="inline-flex min-w-0 max-w-full items-center gap-1 overflow-hidden rounded-lg border border-ink-200 bg-ink-50 px-2 py-1 text-[0.6875rem] text-ink-700"
            >
              <Icon
                name="attachment"
                className="h-3.5 w-3.5 shrink-0 text-brand-700"
              />
              <span
                dir="ltr"
                className="min-w-0 max-w-[7.5rem] truncate text-start font-medium"
              >
                {file.name}
              </span>
              <span className="shrink-0 text-[0.625rem] text-ink-500 tabular">
                {formatFileSize(file.size)}
              </span>
              {onRemoveAttachment ? (
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(file.id)}
                  disabled={disabled || attachmentBusy}
                  aria-label={`حذف ${file.name}`}
                  title="حذف فایل"
                  className="ms-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-ink-500 transition-colors hover:bg-ink-200 hover:text-ink-800 disabled:opacity-50"
                >
                  <Icon name="x" className="h-3 w-3" />
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
      {attachmentError ? (
        <p
          role="alert"
          className="text-[0.6875rem] font-semibold leading-5 text-danger-600"
        >
          {attachmentError}
        </p>
      ) : null}
      <div className="flex items-end gap-2">
        <div className="relative flex min-w-0 flex-1 items-end">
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
            style={{
              minHeight: 0,
              resize: "none",
              paddingInlineEnd: onAddAttachment ? 44 : undefined,
            }}
            className={cn(
              "min-h-0 flex-1 resize-none overflow-hidden py-2.5 leading-6",
              textareaClassName,
            )}
          />
          {onAddAttachment ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                className="sr-only"
                tabIndex={-1}
                aria-label="پیوست فایل"
                onChange={(event) => {
                  const selected = event.target.files?.[0] ?? null;
                  event.target.value = "";
                  if (selected) void onAddAttachment(selected);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={disabled || attachmentBusy}
                aria-label="پیوست فایل"
                title="پیوست فایل"
                className="absolute bottom-1.5 left-1.5 inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-ink-100 hover:text-brand-700 disabled:opacity-50"
              >
                {attachmentBusy ? (
                  <Spinner className="h-4 w-4" />
                ) : (
                  <Icon name="attachment" className="h-4 w-4" />
                )}
              </button>
            </>
          ) : null}
        </div>
        <Button
          type="button"
          size="md"
          icon="send"
          aria-label={sendLabel}
          title={sendLabel}
          loading={loading}
          disabled={!canSend}
          onClick={handleSend}
          className="h-11 w-11 shrink-0 px-0"
        />
      </div>
    </div>
  );
}
