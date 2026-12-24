"use client";

import * as React from "react";
import { Icon } from "~/components/icons";
import { toPersianDigits } from "~/shared/persian";
import { cn } from "./cn";

export type ChatRole = "user" | "assistant";

export interface ChatMessageProps {
  role: ChatRole;
  /** Shown above an assistant message (e.g. the sender's name). */
  name?: string;
  /** Time the message was sent. */
  time?: Date;
  /**
   * True for a message that directly follows another message from the same
   * sender in a run: the sender's name and avatar are shown only once.
   */
  continuation?: boolean;
  /** Hide the sender avatar (e.g. the compact /apply support widget). */
  hideAvatar?: boolean;
  className?: string;
  children: React.ReactNode;
}

const clock = (date: Date) =>
  toPersianDigits(
    `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`,
  );

/**
 * پیام چت (adapted from vibefarsi.ir/components/chat-message).
 * The viewer's own messages are bubbles at the inline-start; replies from the
 * other side are plain text with a name and time above them.
 */
export function ChatMessage({
  role,
  name,
  time,
  continuation = false,
  hideAvatar = false,
  className,
  children,
}: ChatMessageProps) {
  if (role === "user") {
    return (
      <div
        className={cn(
          "relative flex items-end justify-start gap-1.5",
          className,
        )}
      >
        <span className="sr-only">شما:</span>
        <div className="min-w-0 w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-ss-md bg-brand-700 px-4 py-2.5 text-sm leading-7 text-white">
          {children}
        </div>
        {time ? (
          <time
            dateTime={time.toISOString()}
            className="mb-0.5 shrink-0 px-0.5 text-[11px] text-ink-500 tabular"
          >
            {clock(time)}
          </time>
        ) : null}
      </div>
    );
  }
  return (
    <div className={cn("flex items-end justify-end gap-2", className)}>
      <div className="min-w-0 max-w-[85%]">
        {!continuation && name ? (
          <p className="mb-1 text-end text-xs text-ink-500">
            <span className="font-bold text-ink-800">{name ?? "پشتیبان"}</span>
          </p>
        ) : null}
        <div className="flex items-end gap-1.5">
          {time ? (
            <time
              dateTime={time.toISOString()}
              className="mb-0.5 shrink-0 px-0.5 text-[11px] text-ink-500 tabular"
            >
              {clock(time)}
            </time>
          ) : null}
          <div className="min-w-0 w-fit max-w-full whitespace-pre-wrap break-words rounded-2xl rounded-se-md border border-ink-200 bg-ink-50 px-4 py-2.5 text-sm leading-7 text-ink-800">
            {children}
          </div>
        </div>
      </div>
      {hideAvatar ? null : continuation ? (
        <span className="size-8 shrink-0" aria-hidden="true" />
      ) : (
        <div className="mb-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-ink-200 bg-card text-brand-700">
          <Icon name="user" className="size-4" />
        </div>
      )}
    </div>
  );
}

/** A centered rule between messages, used for ticket close/reopen events. */
export function ChatEventDivider({
  label,
  time,
  className,
}: {
  label: string;
  time?: Date;
  className?: string;
}) {
  return (
    <div
      role="separator"
      aria-label={label}
      className={cn("my-1 flex items-center gap-2.5", className)}
    >
      <span aria-hidden="true" className="h-px flex-1 bg-ink-200" />
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-ink-50 px-2.5 py-1 text-[0.6875rem] font-semibold text-ink-600 ring-1 ring-inset ring-ink-200">
        <Icon name="clock" className="h-3.5 w-3.5 shrink-0" />
        <span>{label}</span>
        {time ? (
          <time dateTime={time.toISOString()} className="text-ink-500 tabular">
            {clock(time)}
          </time>
        ) : null}
      </span>
      <span aria-hidden="true" className="h-px flex-1 bg-ink-200" />
    </div>
  );
}

export interface ChatThreadProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Keeps the view pinned to the newest message while the reader is at the bottom. */
  follow?: boolean;
}

/** رشته‌ی گفت‌وگو: a scrolling log that follows new messages when at the bottom. */
export function ChatThread({
  follow = true,
  className,
  children,
  ...props
}: ChatThreadProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const pinned = React.useRef(true);

  React.useEffect(() => {
    const el = ref.current;
    if (!el || !follow) return;
    const onScroll = () => {
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    };
    const observer = new MutationObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    el.addEventListener("scroll", onScroll, { passive: true });
    el.scrollTop = el.scrollHeight;
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", onScroll);
    };
  }, [follow]);

  return (
    <div
      ref={ref}
      role="log"
      aria-label="گفت‌وگو"
      aria-live="polite"
      tabIndex={0}
      className={cn(
        "relative flex flex-col gap-4 overflow-x-hidden overflow-y-auto focus-visible:outline-none",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
