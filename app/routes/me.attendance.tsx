import type { Route } from "./+types/me.attendance";
import { useEffect, useState } from "react";
import { useFetcher, useSearchParams } from "react-router";
import { requireStudent, mutationGuard, fail, readJson } from "~/.server/guards";
import { getTodayForStudent, punchStudent } from "~/.server/services/attendance";
import { getSettings } from "~/.server/services/settings";
import { punchSchema } from "~/shared/schemas";
import type { AttendanceState, ActionResult, PunchAction } from "~/shared/types";
import { formatJalali, formatClockFa, localTimeString } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import {
  ACTION_LABELS,
  isWithinWorkHours,
  nextActionLabel,
} from "~/shared/attendance";
import { clockToMinutes } from "~/shared/time";
import { TodayTimeline } from "~/components/attendance";
import { TimeInput24 } from "~/components/time-input-24";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Modal,
  PageHeader,
  Stat,
  Toast,
} from "~/components/ui";
import { Icon } from "~/components/icons";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const today = await getTodayForStudent(user.studentId);
  return { user, today };
}

export async function action({ request }: Route.ActionArgs) {
  const user = await requireStudent(request);
  const guard = mutationGuard(request);
  if (guard) return guard;

  const body = await readJson(request);
  const parsed = punchSchema.safeParse(body);
  if (!parsed.success) return fail("درخواست نامعتبر است.");

  const result = await punchStudent(
    user.studentId,
    parsed.data.action,
    parsed.data.time || undefined,
  );
  if (!result.ok) {
    const settings = await getSettings();
    return {
      ok: false as const,
      error: result.error,
      state: result.state,
      date: result.date,
      timeZone: settings.timezone,
    };
  }

  return {
    ok: true as const,
    state: result.data.state,
    date: result.data.date,
    timeZone: result.data.timeZone,
    already: result.data.already,
    message: result.data.already
      ? "این عمل قبلاً ثبت شده است."
      : result.data.state.pendingAction
        ? `${ACTION_LABELS[parsed.data.action as PunchAction]} ثبت شد و در انتظار تایید مدیر است.`
        : `${ACTION_LABELS[parsed.data.action as PunchAction]} با موفقیت ثبت شد.`,
  };
}

export function meta() {
  return [{ title: "ثبت حضور | سامانه هوشمند حضور و غیاب" }];
}

type PunchResponse = ActionResult & {
  state?: AttendanceState;
  date?: string;
  timeZone?: string;
  already?: boolean;
};

function currentTimeInZone(timeZone: string): string {
  return localTimeString(new Date(), timeZone);
}

export default function StudentAttendance({ loaderData }: Route.ComponentProps) {
  const { today } = loaderData;
  const fetcher = useFetcher<PunchResponse>();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState(today.state);
  const [message, setMessage] = useState<{
    tone: "success" | "error" | "info";
    text: string;
    id: number;
  } | null>(null);
  const [modalAction, setModalAction] = useState<PunchAction | null>(null);
  const [manual, setManual] = useState(false);
  const [time, setTime] = useState("");
  const [error, setError] = useState<string | null>(null);
  const sending = fetcher.state !== "idle";

  const { timeZone, workDay } = today;
  const nowTime = currentTimeInZone(timeZone);
  const currentTimeAllowed =
    workDay.enabled && isWithinWorkHours(workDay, nowTime);

  function showMessage(tone: "success" | "error" | "info", text: string) {
    setMessage({ tone, text, id: Date.now() });
  }

  useEffect(() => {
    const data = fetcher.data;
    if (!data) return;
    if (data.state) setState(data.state);
    if (data.ok) {
      showMessage("success", data.message ?? "ثبت شد.");
      setModalAction(null);
      setError(null);
    } else {
      setError(data.error);
    }
  }, [fetcher.data]);

  useEffect(() => {
    setState(today.state);
  }, [today.state]);

  const entryAction: PunchAction | null =
    state.nextAction === "entry1" || state.nextAction === "entry2"
      ? state.nextAction
      : null;
  const exitAction: PunchAction | null =
    state.nextAction === "exit1" || state.nextAction === "exit2"
      ? state.nextAction
      : null;

  function openPunch(action: PunchAction) {
    const now = currentTimeInZone(timeZone);
    setError(null);
    // Manual corrections are always available, even on a disabled day or
    // outside the working window. Only a future timestamp is forbidden.
    const canUseCurrentTime =
      workDay.enabled && isWithinWorkHours(workDay, now);
    setManual(!canUseCurrentTime);
    setTime(now);
    setModalAction(action);
  }

  useEffect(() => {
    const focus = params.get("focus");
    if (focus !== "entry" && focus !== "exit") return;
    const action = focus === "entry" ? entryAction : exitAction;
    if (action) openPunch(action);
    const next = new URLSearchParams(params);
    next.delete("focus");
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  function validatePunch(action: PunchAction, chosen: string): string | null {
    const label = action.startsWith("entry") ? "ورود" : "خروج";
    if (!manual) {
      if (!workDay.enabled) {
        return "ثبت با زمان فعلی در این روز فعال نیست؛ از «ورود دستی زمان» استفاده کنید.";
      }
      if (!isWithinWorkHours(workDay, chosen)) {
        return `زمان ${label} با زمان فعلی باید داخل بازه ساعت کاری (${toPersianDigits(workDay.start)} تا ${toPersianDigits(workDay.end)}) باشد؛ برای ثبت خارج از این بازه از «ورود دستی زمان» استفاده کنید.`;
      }
    } else if (
      clockToMinutes(chosen) > clockToMinutes(currentTimeInZone(timeZone))
    ) {
      return "زمان دستی نمی‌تواند بعد از زمان فعلی باشد.";
    }

    const chosenMinutes = clockToMinutes(chosen);
    const compareWith = (value: string | null, message: string) => {
      if (value && chosenMinutes <= clockToMinutes(localTimeString(value, timeZone))) {
        return message;
      }
      return null;
    };
    if (action === "exit1" && state.entry1) {
      return compareWith(state.entry1, "ساعت خروج باید بعد از ساعت ورود باشد.");
    }
    if (action === "entry2" && state.exit1) {
      return compareWith(
        state.exit1,
        "ساعت ورود مجدد باید بعد از خروج قبلی باشد.",
      );
    }
    if (action === "exit2" && state.entry2) {
      return compareWith(state.entry2, "ساعت خروج باید بعد از ساعت ورود باشد.");
    }
    return null;
  }

  function submitPunch() {
    if (!modalAction || sending) return;
    const chosen = manual ? time : currentTimeInZone(timeZone);
    const clientError = validatePunch(modalAction, chosen);
    if (clientError) {
      setError(clientError);
      return;
    }
    setError(null);
    fetcher.submit(
      {
        action: modalAction,
        time: manual ? chosen : "",
      },
      { method: "post", encType: "application/json" },
    );
  }

  const actionLabel = modalAction
    ? modalAction.startsWith("entry")
      ? "ورود"
      : "خروج"
    : "";

  return (
    <div>
      <PageHeader
        eyebrow={formatJalali(today.date, "weekday")}
        title="ثبت ورود و خروج"
        actions={
          <Badge
            tone={
              state.pendingAction
                ? "amber"
                : state.completed
                  ? "green"
                  : state.entry1
                    ? "amber"
                    : "slate"
            }
            dot
          >
            {state.pendingAction
              ? "در انتظار تایید مدیر"
              : state.completed
                ? "ثبت امروز تکمیل شده"
                : `مرحله بعد: ${nextActionLabel(state.nextAction)}`}
          </Badge>
        }
      />

      {workDay.enabled ? (
        <Alert tone="info" className="mb-4" dismissible>
          ساعت کاری امروز: {toPersianDigits(workDay.start)} تا{" "}
          {toPersianDigits(workDay.end)}
        </Alert>
      ) : null}

      {state.pendingAction ? (
        <Alert tone="warning" className="mb-4">
          ثبت {state.pendingAction.startsWith("entry") ? "ورود" : "خروج"} شما در
          انتظار تایید مدیر است و پس از تایید در فهرست حاضران نمایش داده می‌شود.
        </Alert>
      ) : null}

      {message ? (
        <Toast
          key={message.id}
          tone={message.tone}
          position="bottom-left"
          autoHideMs={6000}
        >
          {message.text}
        </Toast>
      ) : null}

      <Card className="mb-4" data-tour-id="punch-timeline">
        <CardHeader title="وضعیت امروز" icon="clock" />
        <div className="p-4 sm:p-5">
          <TodayTimeline state={state} timeZone={timeZone} />
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2" data-tour-id="punch-actions">
        <div className="rounded-2xl border border-emerald-200 bg-white p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Icon name="check-circle" className="h-4.5 w-4.5" />
            </span>
            <div>
              <p className="text-sm font-bold text-ink-800">ثبت ورود</p>
              <p className="text-[10px] text-ink-400 tabular">
                {state.entry1
                  ? `آخرین ورود: ${formatClockFa(state.entry2 ?? state.entry1, timeZone)}`
                  : "بدون ورود"}
              </p>
            </div>
          </div>
          <Button
            type="button"
            onClick={() => entryAction && openPunch(entryAction)}
            disabled={!entryAction}
            variant="success"
            className="mt-3 w-full"
            size="lg"
          >
            ثبت ورود
          </Button>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-white p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <Icon name="logout" className="h-4.5 w-4.5" />
            </span>
            <div>
              <p className="text-sm font-bold text-ink-800">ثبت خروج</p>
              <p className="text-[10px] text-ink-400 tabular">
                {state.exit1
                  ? `آخرین خروج: ${formatClockFa(state.exit2 ?? state.exit1, timeZone)}`
                  : "بدون خروج"}
              </p>
            </div>
          </div>
          <Button
            type="button"
            onClick={() => exitAction && openPunch(exitAction)}
            disabled={!exitAction}
            variant="danger"
            className="mt-3 w-full"
            size="lg"
          >
            ثبت خروج
          </Button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat
          label="ورود"
          value={state.entry1 ? formatClockFa(state.entry1, timeZone) : "—"}
          icon="clock"
        />
        <Stat
          label="خروج"
          value={state.exit1 ? formatClockFa(state.exit1, timeZone) : "—"}
          icon="logout"
          tone="red"
        />
        <Stat
          label="ورود"
          value={state.entry2 ? formatClockFa(state.entry2, timeZone) : "—"}
          icon="clock"
          tone="green"
        />
        <Stat
          label="خروج"
          value={state.exit2 ? formatClockFa(state.exit2, timeZone) : "—"}
          icon="logout"
          tone="amber"
        />
      </div>

      <Modal
        open={modalAction !== null}
        onClose={() => {
          if (sending) return;
          setModalAction(null);
          setError(null);
        }}
        title={`ثبت ${actionLabel}`}
        description={`مرحله بعد: ${actionLabel} — ${formatJalali(today.date, "weekday")}`}
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setModalAction(null)}
              disabled={sending}
            >
              انصراف
            </Button>
            <Button
              type="button"
              variant={modalAction?.startsWith("entry") ? "success" : "danger"}
              loading={sending}
              onClick={submitPunch}
            >
              ثبت {actionLabel}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {workDay.enabled ? (
            <Alert tone="info">
              ثبت با «زمان فعلی» فقط بین ساعت {toPersianDigits(workDay.start)}{" "}
              تا {toPersianDigits(workDay.end)} ممکن است. ثبت دستی زمان در هر
              ساعتی از امروز — حتی خارج از این بازه یا در روز غیرفعال — ممکن
              است؛ فقط نباید بعد از زمان فعلی باشد.
            </Alert>
          ) : (
            <Alert tone="info">
              امروز روز فعال نیست و ثبت با «زمان فعلی» بسته است. با «ورود دستی
              زمان» می‌توانید ورود یا خروج امروز را ثبت کنید؛ زمان انتخابی نباید
              بعد از زمان فعلی باشد.
            </Alert>
          )}

          {error ? (
            <Toast key={error} tone="error" position="bottom-left" autoHideMs={7000}>
              {error}
            </Toast>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                if (!currentTimeAllowed) return;
                setManual(false);
                setError(null);
              }}
              disabled={!currentTimeAllowed}
              title={
                currentTimeAllowed
                  ? undefined
                  : "زمان فعلی خارج از بازه مجاز است؛ از ثبت دستی زمان استفاده کنید."
              }
              aria-pressed={!manual}
              className={
                !manual
                  ? "rounded-xl border-2 border-brand-500 bg-brand-50 px-3 py-3 text-center disabled:cursor-not-allowed disabled:opacity-50"
                  : "rounded-xl border border-ink-200 bg-white px-3 py-3 text-center hover:border-brand-300 disabled:cursor-not-allowed disabled:opacity-50"
              }
            >
              <span className="block text-xs font-bold text-ink-800">زمان فعلی</span>
              <span className="mt-1 block text-sm font-extrabold text-brand-700 tabular">
                {toPersianDigits(nowTime)}
              </span>
              {!currentTimeAllowed ? (
                <span className="mt-0.5 block text-[10px] text-rose-500">
                  خارج از بازه مجاز
                </span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => {
                setManual(true);
                setError(null);
              }}
              aria-pressed={manual}
              className={
                manual
                  ? "rounded-lg border-2 border-brand-500 bg-brand-50 px-3 py-3 text-center"
                  : "rounded-lg border border-ink-200 bg-white px-3 py-3 text-center hover:border-brand-300"
              }
            >
              <span className="block text-xs font-bold text-ink-800">ورود دستی زمان</span>
              <span className="mt-1 block text-[11px] text-ink-500">
                انتخاب ساعت ۲۴ ساعته
              </span>
            </button>
          </div>

          {manual ? (
            <div className="rounded-xl border border-ink-200 bg-ink-50/50 p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-ink-700">
                  زمان {actionLabel} را انتخاب کنید
                </span>
                <TimeInput24
                  value={time}
                  onChange={(value) => {
                    setTime(value);
                    setError(null);
                  }}
                  disabled={sending}
                  ariaLabel={`زمان ${actionLabel}`}
                />
              </div>
              <p className="mt-2 text-[10px] text-ink-400">
                قالب ۲۴ ساعته است؛ مثال: {toPersianDigits("14:30")}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-ink-200 bg-ink-50/50 p-3 text-center">
              <p className="text-xs text-ink-600">
                زمان {actionLabel} شما در لحظه ثبت:{" "}
                <span className="font-extrabold text-ink-900 tabular">
                  {toPersianDigits(nowTime)}
                </span>
              </p>
            </div>
          )}

          <div className="rounded-xl border border-ink-100 bg-white px-3 py-2 text-[11px] text-ink-500">
            {modalAction === "exit1" || modalAction === "exit2" ? (
              <span>
                ساعت {actionLabel} باید بعد از{" "}
                {modalAction === "exit1"
                  ? state.entry1
                    ? `ورود ${formatClockFa(state.entry1, timeZone)}`
                    : "ورود"
                  : state.entry2
                    ? `ورود ${formatClockFa(state.entry2, timeZone)}`
                    : "ورود"}
                {" "}باشد.
              </span>
            ) : modalAction === "entry2" ? (
              <span>
                ساعت ورود مجدد باید بعد از خروج{" "}
                {formatClockFa(state.exit1, timeZone)} باشد.
              </span>
            ) : (
              <span>
                {manual
                  ? "زمان دستی فقط نباید بعد از زمان فعلی باشد."
                  : "ساعت ورود با زمان فعلی باید داخل بازه ساعت کاری باشد."}
              </span>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
