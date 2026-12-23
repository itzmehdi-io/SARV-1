"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useFetcher, useRevalidator } from "react-router";
import type {
  ActionResult,
  SupportTicket,
  SupportTicketStatus,
} from "~/shared/types";
import {
  DEFAULT_SUPPORT_TICKET_CATEGORY,
  SUPPORT_TICKET_CATEGORIES,
  type SupportTicketCategory,
} from "~/shared/constants";
import { formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import {
  Badge,
  Button,
  ChatComposer,
  ChatMessage,
  ChatThread,
  Field,
  Input,
  Select,
  Textarea,
  Toast,
  Tooltip,
  toastKey,
  cn,
} from "~/components/ui";
import type { Tone } from "~/components/ui";
import { Icon } from "~/components/icons";
import { useDismissable } from "~/components/ui/overlay";

const STATUS_META: Record<SupportTicketStatus, { label: string; tone: Tone }> =
  {
    open: { label: "در انتظار پاسخ", tone: "brand" },
    waiting: { label: "پاسخ داده شد", tone: "amber" },
    done: { label: "بسته‌شده", tone: "slate" },
  };

const isUnreadForStudent = (ticket: SupportTicket) =>
  ticket.status === "waiting" &&
  (!ticket.studentReadAt || ticket.studentReadAt < ticket.updatedAt);

const dayPart = (iso: string) => iso.slice(0, 10);

type View = "list" | "new" | "chat";

/**
 * Floating support entry point for the /apply page. Hovering or focusing the
 * button shows the help tooltip; clicking opens a small panel. When the member
 * already has tickets the panel opens on the ticket list (never on a blank new
 * ticket form), and picking a ticket opens its conversation inside the same
 * panel. Tickets are stored against the member account, so they stay available
 * after reactivation and appear in the support history and audit trail.
 */
export function SupportWidget({
  tickets,
  action,
}: {
  tickets: SupportTicket[];
  /** Defaults to the current route (the apply action accepts JSON). */
  action?: string;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("list");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState<SupportTicketCategory>(
    DEFAULT_SUPPORT_TICKET_CATEGORY,
  );
  const [body, setBody] = useState("");
  const [reply, setReply] = useState("");
  const [serverFieldErrors, setServerFieldErrors] = useState<
    Record<string, string> | undefined
  >(undefined);
  const fetcher = useFetcher<ActionResult>();
  const readFetcher = useFetcher<ActionResult>();
  const revalidator = useRevalidator();
  const handled = useRef<ActionResult | null>(null);
  const handledRead = useRef<ActionResult | null>(null);
  const intentRef = useRef<"create" | "reply" | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const subjectId = useId();
  const categoryId = useId();
  const messageId = useId();
  const busy = fetcher.state !== "idle";

  const close = useCallback(() => setOpen(false), []);
  useDismissable({
    open,
    onClose: close,
    triggerRef,
    floatingRef: panelRef,
  });

  useEffect(() => {
    const data = fetcher.data;
    if (!data || data === handled.current) return;
    handled.current = data;
    const intent = intentRef.current;
    if (data.ok) {
      if (intent === "create") {
        // After sending a ticket the panel returns to the history list instead
        // of leaving the empty new-ticket form open.
        setSubject("");
        setCategory(DEFAULT_SUPPORT_TICKET_CATEGORY);
        setBody("");
        setReply("");
        setServerFieldErrors(undefined);
        setActiveId(null);
        setView("list");
      } else if (intent === "reply") {
        setReply("");
      }
      void revalidator.revalidate();
    } else if (intent === "create") {
      setServerFieldErrors(data.fieldErrors);
    }
  }, [fetcher.data, revalidator]);

  // Opening a ticket marks it read so the member's waiting badge clears once
  // they are back in the panel.
  useEffect(() => {
    const data = readFetcher.data;
    if (!data || data === handledRead.current) return;
    handledRead.current = data;
    if (data.ok) void revalidator.revalidate();
  }, [readFetcher.data, revalidator]);

  useEffect(() => {
    if (!open || view !== "new") return;
    const raf = window.requestAnimationFrame(() => {
      subjectRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, view]);

  const active = tickets.find((ticket) => ticket.id === activeId) ?? null;
  const effectiveView: View = view === "chat" && !active ? "list" : view;
  const canSubmit =
    subject.trim().length >= 3 && body.trim().length >= 5 && !busy;
  const canReply = reply.trim().length > 0 && !busy;

  function openPanel() {
    setServerFieldErrors(undefined);
    setActiveId(null);
    setReply("");
    // Members with existing tickets land on their history; first-time members
    // go straight to the new-ticket form.
    setView(tickets.length > 0 ? "list" : "new");
    setOpen(true);
  }

  function togglePanel() {
    if (open) {
      setOpen(false);
      return;
    }
    openPanel();
  }

  function openTicket(ticketId: string) {
    // Viewing a ticket does not mark it read; that needs the explicit button
    // below or a reply.
    setActiveId(ticketId);
    setView("chat");
    setReply("");
  }

  function markRead(ticketId: string) {
    readFetcher.submit(
      { intent: "read", ticketId },
      {
        method: "post",
        encType: "application/json",
        ...(action ? { action } : null),
      },
    );
  }

  function submit() {
    if (!canSubmit) return;
    intentRef.current = "create";
    setServerFieldErrors(undefined);
    fetcher.submit(
      {
        intent: "create",
        category,
        subject: subject.trim(),
        body: body.trim(),
      },
      {
        method: "post",
        encType: "application/json",
        ...(action ? { action } : null),
      },
    );
  }

  function sendReply(ticketId: string) {
    if (!canReply || !active || active.status === "done") return;
    intentRef.current = "reply";
    fetcher.submit(
      { intent: "reply", ticketId, body: reply.trim() },
      {
        method: "post",
        encType: "application/json",
        ...(action ? { action } : null),
      },
    );
  }

  return (
    <>
      {fetcher.data && !fetcher.data.ok ? (
        <Toast
          key={toastKey(fetcher.data)}
          tone="error"
          position="bottom-left"
          autoHideMs={7000}
        >
          {fetcher.data.error}
        </Toast>
      ) : null}
      {fetcher.data?.ok ? (
        <Toast
          key={toastKey(fetcher.data)}
          tone="success"
          position="bottom-left"
        >
          {fetcher.data.message ?? "تیکت شما ارسال شد."}
        </Toast>
      ) : null}

      <div className="no-print fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] z-dropdown flex flex-col items-start gap-3 sm:right-6 sm:bottom-6">
        {open ? (
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-label="پشتیبانی"
            className="fade-in flex h-[min(70dvh,30rem)] w-[min(23rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-ink-200 bg-popover text-popover-foreground shadow-pop"
          >
            <div className="flex shrink-0 items-center gap-2 border-b border-ink-200 px-3 py-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="بستن پشتیبانی"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600"
              >
                <Icon name="x" className="h-3.5 w-3.5" />
              </button>
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                  <Icon name="message" className="h-4 w-4" />
                </span>
                <p className="truncate text-xs font-extrabold text-ink-900">
                  ارتباط با پشتیبانی
                </p>
              </div>
            </div>

            {effectiveView === "list" ? (
              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[0.6875rem] font-bold text-ink-800">
                    تیکت‌های شما{" "}
                    <span className="font-medium text-ink-500">
                      ({toPersianDigits(tickets.length)})
                    </span>
                  </p>
                  <Button
                    type="button"
                    size="xs"
                    icon="plus"
                    onClick={() => {
                      setServerFieldErrors(undefined);
                      setView("new");
                    }}
                  >
                    تیکت جدید
                  </Button>
                </div>
                {tickets.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-ink-300 px-3 py-6 text-center text-[0.6875rem] text-ink-500">
                    هنوز تیکتی ثبت نشده است.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {tickets.map((ticket) => {
                      const meta = STATUS_META[ticket.status];
                      const lastMessage =
                        ticket.messages[ticket.messages.length - 1]?.body;
                      return (
                        <li key={ticket.id}>
                          <button
                            type="button"
                            onClick={() => openTicket(ticket.id)}
                            className="flex w-full flex-col gap-1 rounded-xl border border-ink-200 bg-card px-3 py-2 text-start transition-colors hover:border-brand-200 hover:bg-brand-50/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="line-clamp-1 min-w-0 text-xs font-bold text-ink-900">
                                {ticket.subject}
                              </p>
                              {isUnreadForStudent(ticket) ? (
                                <Badge tone="amber">خوانده نشده</Badge>
                              ) : (
                                <Badge tone={meta.tone}>{meta.label}</Badge>
                              )}
                            </div>
                            {lastMessage ? (
                              <p className="line-clamp-1 text-[0.625rem] leading-5 text-ink-500">
                                {lastMessage}
                              </p>
                            ) : null}
                            <div className="mt-0.5 flex items-center justify-between gap-2 text-[0.625rem] text-ink-500">
                              <span className="flex items-center gap-1.5">
                                <span className="font-semibold text-brand-700">
                                  {ticket.category}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span dir="ltr">
                                  TK-{toPersianDigits(ticket.code)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {formatJalali(dayPart(ticket.updatedAt))}
                                </span>
                              </span>
                              <Icon
                                name="chevron-left"
                                className="h-3.5 w-3.5 shrink-0 text-ink-400"
                              />
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : effectiveView === "new" ? (
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-2.5">
                {tickets.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setServerFieldErrors(undefined);
                      setView("list");
                    }}
                    className="inline-flex items-center gap-1 text-[0.6875rem] font-bold text-brand-700 hover:underline"
                  >
                    <Icon name="arrow-right" className="h-3.5 w-3.5" />
                    بازگشت به تیکت‌ها
                  </button>
                ) : null}
                <div className="space-y-3">
                  <Field label="دسته‌بندی" htmlFor={categoryId} required>
                    <Select
                      id={categoryId}
                      value={category}
                      onChange={(event) =>
                        setCategory(event.target.value as SupportTicketCategory)
                      }
                      disabled={busy}
                    >
                      {SUPPORT_TICKET_CATEGORIES.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label="موضوع"
                    htmlFor={subjectId}
                    required
                    error={serverFieldErrors?.subject}
                  >
                    <Input
                      ref={subjectRef}
                      id={subjectId}
                      value={subject}
                      onChange={(event) => {
                        setSubject(event.target.value);
                        setServerFieldErrors(undefined);
                      }}
                      placeholder="مثلا: مشکل در پرداخت"
                      maxLength={120}
                      disabled={busy}
                    />
                  </Field>
                  <Field
                    label="پیام"
                    htmlFor={messageId}
                    required
                    error={serverFieldErrors?.body}
                  >
                    <Textarea
                      id={messageId}
                      value={body}
                      onChange={(event) => {
                        setBody(event.target.value);
                        setServerFieldErrors(undefined);
                      }}
                      placeholder="مشکل یا سوال خود را بنویسید."
                      rows={3}
                      maxLength={2000}
                      disabled={busy}
                    />
                  </Field>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[0.625rem] text-ink-500 tabular">
                      {toPersianDigits(body.length)} / ۲۰۰۰
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      icon="message"
                      loading={busy}
                      disabled={!canSubmit}
                      onClick={submit}
                    >
                      ارسال تیکت
                    </Button>
                  </div>
                </div>
              </div>
            ) : active ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="shrink-0 border-b border-ink-200 px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setView("list")}
                      aria-label="بازگشت به تیکت‌ها"
                      title="بازگشت به تیکت‌ها"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-brand-700 transition-colors hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600"
                    >
                      <Icon name="arrow-right" className="h-3.5 w-3.5" />
                    </button>
                    <h3 className="min-w-0 flex-1 truncate text-xs font-extrabold text-ink-900">
                      {active.subject}
                    </h3>
                    {isUnreadForStudent(active) ? (
                      <Badge tone="amber">خوانده نشده</Badge>
                    ) : (
                      <Badge tone={STATUS_META[active.status].tone}>
                        {STATUS_META[active.status].label}
                      </Badge>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[0.5625rem] leading-4 text-ink-500">
                    <span className="font-semibold text-brand-700">
                      {active.category}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span dir="ltr">TK-{toPersianDigits(active.code)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatJalali(dayPart(active.createdAt))}</span>
                    {isUnreadForStudent(active) ? (
                      <button
                        type="button"
                        onClick={() => markRead(active.id)}
                        disabled={readFetcher.state !== "idle"}
                        className="ms-auto inline-flex shrink-0 items-center gap-1 rounded-md border border-ink-200 bg-card px-1.5 py-0.5 text-[0.5625rem] font-bold text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-50 disabled:opacity-50"
                      >
                        <Icon name="check" className="h-3 w-3" />
                        خوانده شد
                      </button>
                    ) : null}
                  </div>
                </div>

                <ChatThread className="min-h-0 flex-1 gap-2.5 overflow-y-auto px-3.5 py-3">
                  {active.messages.map((message, index, messages) => {
                    const own = message.senderRole === "student";
                    const continuation =
                      messages[index - 1]?.senderRole === message.senderRole;
                    return (
                      <ChatMessage
                        key={message.id}
                        role={own ? "user" : "assistant"}
                        name={own ? undefined : "پشتیبانی"}
                        time={new Date(message.createdAt)}
                        continuation={continuation}
                        hideAvatar
                      >
                        {message.body}
                      </ChatMessage>
                    );
                  })}
                </ChatThread>

                {active.status === "done" ? (
                  <div className="shrink-0 border-t border-ink-200 bg-ink-50 px-4 py-2 text-center text-[0.625rem] font-semibold text-ink-500">
                    این تیکت بسته شده است.
                  </div>
                ) : (
                  <div className="shrink-0 border-t border-ink-200 p-3">
                    <ChatComposer
                      value={reply}
                      onChange={setReply}
                      onSend={() => sendReply(active.id)}
                      disabled={busy}
                      loading={busy}
                    />
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        <Tooltip
          content="سوال یا مشکلی دارید؟ به پشتیبانی تیکت ارسال کنید."
          side="top"
          align="end"
          disabled={open}
        >
          <button
            ref={triggerRef}
            type="button"
            onClick={togglePanel}
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            aria-label={open ? "بستن پشتیبانی" : "ارسال تیکت به پشتیبانی"}
            className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-700 text-white shadow-modal transition-colors hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600 sm:h-14 sm:w-14"
          >
            <Icon
              name={open ? "x" : "message"}
              className="h-5 w-5 sm:h-6 sm:w-6"
            />
          </button>
        </Tooltip>
      </div>
    </>
  );
}
