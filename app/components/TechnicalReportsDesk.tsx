"use client";

import { useEffect, useRef, useState } from "react";
import { useFetcher, useRevalidator } from "react-router";
import type {
  ActionResult,
  SupportTicketStatus,
  TechnicalReport,
} from "~/shared/types";
import { formatJalali } from "~/shared/date";
import { normalizeSearchText, toPersianDigits } from "~/shared/persian";
import {
  Badge,
  Button,
  Card,
  ChatMessage,
  ChatThread,
  ConfirmDialog,
  EmptyState,
  Input,
  Textarea,
  Toast,
  toastKey,
  cn,
} from "~/components/ui";
import { Icon } from "~/components/icons";

const STATUS_META: Record<
  SupportTicketStatus,
  { label: string; tone: "brand" | "amber" | "green" | "slate" }
> = {
  open: { label: "جدید — در انتظار بررسی", tone: "brand" },
  waiting: { label: "پاسخ داده شده", tone: "amber" },
  done: { label: "بسته‌شده", tone: "slate" },
};

const dayPart = (iso: string) => iso.slice(0, 10);

function isUnread(report: TechnicalReport): boolean {
  if (report.status === "done") return false;
  return (
    !report.developerReadAt || report.developerReadAt < report.updatedAt
  );
}

/**
 * Developer-only inbox for technical issue reports filed from the account
 * menu. Mirrors the support ticket desk layout but reads and writes the
 * separate technical report tables, so other admins and members never see it.
 */
export function TechnicalReportsDesk({
  reports,
  counts,
}: {
  reports: TechnicalReport[];
  counts: { open: number; unread: number };
}) {
  const fetcher = useFetcher<ActionResult>();
  const readFetcher = useFetcher<ActionResult>();
  const revalidator = useRevalidator();
  const busy = fetcher.state !== "idle";
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const handled = useRef<ActionResult | null>(null);
  const handledRead = useRef<ActionResult | null>(null);
  const readAttemptRef = useRef<string | null>(null);
  const deleteIntentRef = useRef<string | null>(null);
  const threadRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const data = fetcher.data;
    if (!data || data === handled.current) return;
    handled.current = data;
    if (!data.ok) return;
    setDraft("");
    if (deleteIntentRef.current) {
      deleteIntentRef.current = null;
      setDeleteOpen(false);
      setActiveId(null);
    }
  }, [fetcher.data]);

  useEffect(() => {
    const data = readFetcher.data;
    if (!data || data === handledRead.current) return;
    handledRead.current = data;
    if (data.ok) void revalidator.revalidate();
  }, [readFetcher.data, revalidator]);

  useEffect(() => {
    if (!activeId || typeof window === "undefined") return;
    if (!window.matchMedia("(max-width: 1023px)").matches) return;
    const frame = window.requestAnimationFrame(() => {
      threadRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeId]);

  const filtered = reports.filter((report) => {
    const q = normalizeSearchText(query.trim());
    if (!q) return true;
    const haystack = normalizeSearchText(
      [
        report.subject,
        report.reporterName,
        report.code,
        `TR-${report.code}`,
        report.messages[0]?.body ?? "",
      ].join(" "),
    );
    return haystack.includes(q);
  });

  const active = reports.find((report) => report.id === activeId) ?? null;
  const activeUnread = active ? isUnread(active) : false;

  useEffect(() => {
    if (!active || !activeUnread) {
      readAttemptRef.current = null;
      return;
    }
    if (readAttemptRef.current === active.id) return;
    readAttemptRef.current = active.id;
    readFetcher.submit(
      { intent: "read", reportId: active.id },
      { method: "post", encType: "application/json" },
    );
  }, [active, activeUnread, readFetcher]);

  function sendReply(reportId: string) {
    const body = draft.trim();
    if (!body || busy) return;
    fetcher.submit(
      { intent: "reply", reportId, body },
      { method: "post", encType: "application/json" },
    );
  }

  function setStatus(reportId: string, status: SupportTicketStatus) {
    if (busy) return;
    fetcher.submit(
      { intent: "status", reportId, status },
      { method: "post", encType: "application/json" },
    );
  }

  return (
    <div>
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

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-300 px-3 py-2.5 sm:gap-3 sm:px-5 sm:py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-danger-50 text-danger-700">
              <Icon name="warning" className="h-[1.125rem] w-[1.125rem]" />
            </span>
            <div className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="truncate text-sm font-extrabold text-ink-900">
                  گزارش‌های فنی
                </h2>
                <Badge tone="brand">
                  {toPersianDigits(counts.open)} گزارش باز
                </Badge>
                {counts.unread > 0 ? (
                  <Badge tone="amber">
                    {toPersianDigits(counts.unread)} خوانده‌نشده
                  </Badge>
                ) : null}
              </div>
              <p className="mt-0.5 hidden text-[0.6875rem] text-ink-500 sm:block">
                پیام‌های ارسالی کاربران از بخش «گزارش مشکل» — برای مدیر اصلی و توسعه‌دهنده
              </p>
            </div>
          </div>
        </div>

        <div className="grid lg:h-[34rem] lg:grid-cols-[20rem_1fr] lg:overflow-hidden">
          <aside
            className={cn(
              "min-h-0 min-w-0 flex-col border-b border-ink-300 lg:flex lg:overflow-hidden lg:border-b-0 lg:border-e",
              active ? "hidden lg:flex" : "flex",
            )}
          >
            <div className="p-3">
              <Input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="جست‌وجوی گزارش…"
                aria-label="جست‌وجوی گزارش فنی"
                className="py-2 text-xs"
              />
            </div>
            {filtered.length === 0 ? (
              <div className="p-3">
                <EmptyState
                  icon="warning"
                  title="گزارشی پیدا نشد"
                  description={
                    reports.length === 0
                      ? "هنوز گزارش فنی ثبت نشده است."
                      : "عبارت دیگری امتحان کنید."
                  }
                />
              </div>
            ) : (
              <ul className="max-h-[min(28rem,65dvh)] min-h-0 divide-y divide-ink-100 overflow-y-auto lg:max-h-none lg:flex-1">
                {filtered.map((report) => {
                  const selected = active?.id === report.id;
                  return (
                    <li key={report.id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeId === report.id) return;
                          setDraft("");
                          setActiveId(report.id);
                        }}
                        aria-pressed={selected}
                        className={cn(
                          "flex w-full flex-col gap-1 px-4 py-3 text-start transition-colors hover:bg-ink-50",
                          selected && "bg-brand-50/70",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            dir="ltr"
                            className="font-mono text-[0.625rem] font-bold text-ink-500"
                          >
                            TR-{toPersianDigits(report.code)}
                          </span>
                          {isUnread(report) ? (
                            <Badge tone="amber">خوانده نشده</Badge>
                          ) : (
                            <Badge tone={STATUS_META[report.status].tone}>
                              {STATUS_META[report.status].label}
                            </Badge>
                          )}
                        </div>
                        <p className="line-clamp-1 text-xs font-bold text-ink-900">
                          {report.subject}
                        </p>
                        <p className="truncate text-[0.625rem] text-ink-500">
                          {report.reporterName} ·{" "}
                          {report.reporterRole === "admin" ? "مدیر" : "عضو"} ·{" "}
                          {formatJalali(dayPart(report.updatedAt))}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>

          {active ? (
            <section
              ref={threadRef}
              className="flex h-[min(32rem,70dvh)] min-h-0 min-w-0 scroll-mt-20 flex-col lg:h-auto"
            >
              <div className="shrink-0 border-b border-ink-100 px-4 py-3 sm:px-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 max-w-full items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveId(null);
                          setDraft("");
                        }}
                        aria-label="بازگشت به فهرست گزارش‌ها"
                        title="بازگشت به فهرست گزارش‌ها"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ink-200 bg-card text-ink-500 shadow-card transition-colors hover:bg-ink-50 hover:text-ink-900 lg:hidden"
                      >
                        <Icon name="chevron-right" className="h-3.5 w-3.5" />
                      </button>
                      <h3 className="min-w-0 truncate text-sm font-extrabold text-ink-900 lg:whitespace-normal">
                        {active.subject}
                      </h3>
                    </div>
                    <p className="mt-1 text-[0.6875rem] text-ink-500">
                      <span className="font-semibold text-brand-700">
                        {active.reporterName}
                      </span>{" "}
                      ({active.reporterRole === "admin" ? "مدیر" : "عضو"}) ·{" "}
                      <span dir="ltr">TR-{toPersianDigits(active.code)}</span> ·{" "}
                      {formatJalali(dayPart(active.createdAt), "weekday")}
                    </p>
                  </div>
                  <Badge
                    tone={STATUS_META[active.status].tone}
                    className="shrink-0"
                  >
                    {STATUS_META[active.status].label}
                  </Badge>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {active.status !== "done" ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      icon="check-circle"
                      disabled={busy}
                      onClick={() => setStatus(active.id, "done")}
                    >
                      بستن گزارش
                    </Button>
                  ) : (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        icon="refresh"
                        disabled={busy}
                        onClick={() => setStatus(active.id, "open")}
                      >
                        بازگشایی
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        size="xs"
                        icon="trash"
                        disabled={busy}
                        onClick={() => setDeleteOpen(true)}
                      >
                        حذف گزارش
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <ChatThread className="min-h-0 flex-1 p-4 sm:p-5">
                {active.messages.map((message) => {
                  const isOwn = message.senderRole === "developer";
                  return (
                    <ChatMessage
                      key={message.id}
                      role={isOwn ? "assistant" : "user"}
                      name={message.senderName}
                      time={new Date(message.createdAt)}
                    >
                      <span dir="auto" className="block">
                        {message.body}
                      </span>
                    </ChatMessage>
                  );
                })}
              </ChatThread>

              {active.status === "done" ? (
                <div className="shrink-0 border-t border-ink-100 bg-ink-50 px-4 py-3 text-center text-[0.6875rem] font-semibold text-ink-500">
                  این گزارش بسته شده است. برای پاسخ‌دهی دوباره آن را بازگشایی کنید.
                </div>
              ) : (
                <div className="shrink-0 border-t border-ink-100 p-3 sm:px-4 sm:py-3.5">
                  <div className="flex items-end gap-2">
                    <Textarea
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      placeholder="پاسخ خود را بنویسید…"
                      aria-label="پاسخ به گزارش فنی"
                      rows={2}
                      maxLength={2000}
                      className="min-h-11 flex-1"
                    />
                    <Button
                      type="button"
                      icon="send"
                      size="sm"
                      className="shrink-0"
                      loading={busy}
                      disabled={!draft.trim() || busy}
                      onClick={() => sendReply(active.id)}
                    >
                      ارسال پاسخ
                    </Button>
                  </div>
                </div>
              )}
            </section>
          ) : (
            <section className="hidden items-center justify-center p-6 lg:flex">
              <EmptyState
                icon="warning"
                title="گزارشی انتخاب نشده است"
                description="از فهرست سمت راست یک گزارش فنی را انتخاب کنید."
              />
            </section>
          )}
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(active) && deleteOpen}
        onClose={() => {
          if (!busy) setDeleteOpen(false);
        }}
        title="حذف کامل گزارش فنی"
        description={
          active
            ? `گزارش «${active.subject}» برای همیشه حذف می‌شود.`
            : undefined
        }
        tone="danger"
        confirmLabel="حذف گزارش"
        loading={busy}
        onConfirm={() => {
          if (!active || busy) return;
          deleteIntentRef.current = active.id;
          fetcher.submit(
            { intent: "delete", reportId: active.id },
            { method: "post", encType: "application/json" },
          );
        }}
      >
        <div className="flex items-start gap-2.5 rounded-xl border border-danger-200 bg-danger-50 px-3.5 py-3 text-xs leading-6 text-danger-800">
          <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            همهٔ پیام‌های این گزارش پاک می‌شوند و قابل بازیابی نیستند.
          </p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
