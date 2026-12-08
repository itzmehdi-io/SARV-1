import type { Route } from "./+types/pass.$token";
import { useEffect, useState } from "react";
import { Link, useFetcher } from "react-router";
import { getStudentByCardToken } from "~/.server/services/registrations";
import { getSettings } from "~/.server/services/settings";
import { getTodayForStudent, punchStudent } from "~/.server/services/attendance";
import { clientIp } from "~/.server/session";
import { consumeRateLimit } from "~/.server/realtime/rate-limit";
import { mutationGuard, readJson } from "~/.server/guards";
import { punchSchema } from "~/shared/schemas";
import {
  ACTION_LABELS,
  isWithinWorkHours,
} from "~/shared/attendance";
import { clockToMinutes } from "~/shared/time";
import { formatJalali, localTimeString } from "~/shared/date";
import { membershipState, membershipStatusText } from "~/shared/membership";
import { toPersianDigits } from "~/shared/persian";
import type { AttendanceState, PunchAction } from "~/shared/types";
import { TodayTimeline } from "~/components/attendance";
import { Alert, Badge, Button, Card, Modal, Toast } from "~/components/ui";
import { Icon } from "~/components/icons";
import { BrandLogo } from "~/components/shell";
import { TimeInput24 } from "~/components/time-input-24";

export async function loader({ request, params }: Route.LoaderArgs) {
  const limit = await consumeRateLimit(
    `pass:view:${clientIp(request)}`,
    90,
    60_000,
  );
  if (!limit.allowed) {
    throw new Response("تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.", {
      status: 429,
    });
  }

  const student = await getStudentByCardToken(params.token);
  if (!student) {
    throw new Response("کارت عضویت پیدا نشد", { status: 404 });
  }
  const [settings, today] = await Promise.all([
    getSettings(),
    getTodayForStudent(student.id),
  ]);
  const membership = membershipState(
    student.membershipStart,
    student.membershipEnd,
    today.date,
  );
  return {
    student: {
      firstName: student.firstName,
      lastName: student.lastName,
      seatNo: student.seatNo,
      membershipStart: student.membershipStart,
      membershipEnd: student.membershipEnd,
    },
    today,
    membership,
    campName: settings.campName,
    token: student.cardToken,
  };
}

function currentTimeInZone(timeZone: string): string {
  return localTimeString(new Date(), timeZone);
}

type PunchResponse = {
  ok: boolean;
  error?: string;
  message?: string;
  state?: AttendanceState;
  date?: string;
  timeZone?: string;
  already?: boolean;
};

export async function action({ request, params }: Route.ActionArgs) {
  const student = await getStudentByCardToken(params.token);
  if (!student) {
    return { ok: false, error: "کارت عضویت معتبر نیست." } satisfies PunchResponse;
  }
  const guard = mutationGuard(request);
  if (guard) return guard;

  const limit = await consumeRateLimit(
    `pass:${student.id}:${clientIp(request)}`,
    20,
    60_000,
  );
  if (!limit.allowed) {
    return {
      ok: false,
      error: "تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.",
    } satisfies PunchResponse;
  }

  const body = await readJson(request);
  const parsed = punchSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: "درخواست نامعتبر است." } satisfies PunchResponse;
  }

  const result = await punchStudent(
    student.id,
    parsed.data.action,
    parsed.data.time || undefined,
  );
  if (!result.ok) {
    return {
      ok: false,
      error: result.error,
      state: result.state,
      date: result.date,
    } satisfies PunchResponse;
  }

  return {
    ok: true,
    state: result.data.state,
    date: result.data.date,
    timeZone: result.data.timeZone,
    already: result.data.already,
    message: result.data.already
      ? "این عمل قبلاً ثبت شده است."
      : result.data.state.pendingAction
        ? `${ACTION_LABELS[parsed.data.action as PunchAction]} ثبت شد و در انتظار تایید مدیر است.`
        : `${ACTION_LABELS[parsed.data.action as PunchAction]} با موفقیت ثبت شد.`,
  } satisfies PunchResponse;
}

export function meta() {
  return [
    { title: "ثبت سریع حضور | سامانه هوشمند حضور و غیاب" },
    // The URL contains the member's permanent card token: keep it out of
    // search engines and link previews.
    { name: "robots", content: "noindex, nofollow" },
  ];
}

export default function PassPage({ loaderData }: Route.ComponentProps) {
  const { student, today, membership, campName } = loaderData;
  const fetcher = useFetcher<PunchResponse>();
  const [state, setState] = useState(today.state);
  const [modalAction, setModalAction] = useState<PunchAction | null>(null);
  const [manual, setManual] = useState(false);
  const [manualTime, setManualTime] = useState(currentTimeInZone(today.timeZone));
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const sending = fetcher.state !== "idle";
  const nowTime = currentTimeInZone(today.timeZone);
  const currentTimeAllowed =
    today.workDay.enabled && isWithinWorkHours(today.workDay, nowTime);

  useEffect(() => {
    const data = fetcher.data;
    if (!data) return;
    if (data.state) setState(data.state);
    if (data.ok) {
      setMessage({ tone: "success", text: data.message ?? "ثبت شد." });
      setModalAction(null);
      setError(null);
      setManual(false);
    } else {
      setMessage({ tone: "error", text: data.error ?? "ثبت نشد." });
      setError(data.error ?? "ثبت نشد.");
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
    setMessage(null);
    setError(null);
    setManual(!currentTimeAllowed);
    setManualTime(nowTime);
    setModalAction(action);
  }

  function closePunch() {
    if (sending) return;
    setModalAction(null);
    setError(null);
  }

  function validatePunch(action: PunchAction, chosen: string): string | null {
    const label = action.startsWith("entry") ? "ورود" : "خروج";
    if (!manual) {
      if (!today.workDay.enabled) {
        return "ثبت با زمان فعلی در این روز فعال نیست؛ از «ورود دستی زمان» استفاده کنید.";
      }
      if (!isWithinWorkHours(today.workDay, chosen)) {
        return `زمان ${label} با زمان فعلی باید داخل بازه ساعت کاری (${toPersianDigits(today.workDay.start)} تا ${toPersianDigits(today.workDay.end)}) باشد؛ برای ثبت خارج از این بازه از «ورود دستی زمان» استفاده کنید.`;
      }
    } else if (
      clockToMinutes(chosen) > clockToMinutes(currentTimeInZone(today.timeZone))
    ) {
      return "زمان دستی نمی‌تواند بعد از زمان فعلی باشد.";
    }

    const chosenMinutes = clockToMinutes(chosen);
    const compareWith = (value: string | null, message: string) => {
      if (
        value &&
        chosenMinutes <= clockToMinutes(localTimeString(value, today.timeZone))
      ) {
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

  function punch() {
    if (!modalAction || sending) return;
    const chosen = manual ? manualTime : currentTimeInZone(today.timeZone);
    const problem = validatePunch(modalAction, chosen);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setMessage(null);
    fetcher.submit(
      {
        action: modalAction,
        time: manual ? chosen : "",
      },
      { method: "post", encType: "application/json" },
    );
  }

  const expired = membership.state === "expired";

  function punchModal(action: PunchAction) {
    const isEntry = action.startsWith("entry");
    const label = isEntry ? "ورود" : "خروج";
    return (
      <Modal
        open={modalAction === action}
        onClose={closePunch}
        title={"ثبت " + label}
        description={"مرحله بعد: " + label + " — " + formatJalali(today.date, "weekday")}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={closePunch} disabled={sending}>
              انصراف
            </Button>
            <Button
              type="button"
              variant={isEntry ? "success" : "danger"}
              loading={sending}
              onClick={punch}
            >
              ثبت {label}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {today.workDay.enabled ? (
            <Alert tone="info">
              ثبت با «زمان فعلی» فقط بین ساعت {toPersianDigits(today.workDay.start)}{" "}
              تا {toPersianDigits(today.workDay.end)} ممکن است. ثبت دستی زمان در
              هر ساعتی از امروز — حتی خارج از این بازه یا در روز غیرفعال — ممکن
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
              className={!manual
                ? "rounded-xl border-2 border-brand-500 bg-brand-50 px-3 py-3 text-center disabled:cursor-not-allowed disabled:opacity-50"
                : "rounded-xl border border-ink-200 bg-white px-3 py-3 text-center hover:border-brand-300 disabled:cursor-not-allowed disabled:opacity-50"}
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
              onClick={() => { setManual(true); setError(null); }}
              aria-pressed={manual}
              className={manual
                ? "rounded-xl border-2 border-brand-500 bg-brand-50 px-3 py-3 text-center"
                : "rounded-xl border border-ink-200 bg-white px-3 py-3 text-center hover:border-brand-300"}
            >
              <span className="block text-xs font-bold text-ink-800">ورود دستی زمان</span>
              <span className="mt-1 block text-[11px] text-ink-500">انتخاب ساعت ۲۴ ساعته</span>
            </button>
          </div>
          {manual ? (
            <div className="rounded-xl border border-ink-200 bg-ink-50/50 p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-ink-700">زمان {label} را انتخاب کنید</span>
                <TimeInput24
                  value={manualTime}
                  onChange={(value) => { setManualTime(value); setError(null); }}
                  ariaLabel={"زمان " + label}
                />
              </div>
              <p className="mt-2 text-[10px] text-ink-400">قالب ۲۴ ساعته است؛ مثال: {toPersianDigits("14:30")}</p>
            </div>
          ) : (
            <div className="rounded-xl border border-ink-200 bg-ink-50/50 p-3 text-center text-xs text-ink-600">
              زمان {label} شما در لحظه ثبت:{" "}
              <span className="font-extrabold text-ink-900 tabular">{toPersianDigits(currentTimeInZone(today.timeZone))}</span>
            </div>
          )}
        </div>
      </Modal>
    );
  }


  return (
    <div className="min-h-screen bg-ink-100">
      <header className="border-b border-ink-200 bg-white">
        <div className="mx-auto flex w-full max-w-2xl items-center gap-2 px-4 py-3 sm:max-w-3xl sm:px-6 lg:max-w-4xl">
          <BrandLogo compact />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="break-words text-[11px] font-extrabold leading-4 text-ink-800">
              {campName}
            </p>
            <p className="text-[9px] text-ink-400">ثبت سریع حضور با کارت عضویت</p>
          </div>
          <Link
            to="/"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-3 text-xs font-bold text-ink-600 transition hover:border-brand-300 hover:text-brand-700"
          >
            <Icon name="arrow-left" className="h-3.5 w-3.5" />
            بازگشت به صفحه اصلی
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-4 py-5 sm:max-w-3xl sm:px-6 sm:py-8 lg:max-w-4xl">
        <Card className="overflow-hidden">
          <div className="relative bg-brand-700 px-4 py-4 text-white">
            <div className="relative flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words text-base font-black leading-6">
                  {student.firstName} {student.lastName}
                </p>
                <p className="mt-0.5 text-[10px] font-semibold text-brand-200">
                  {formatJalali(today.date, "weekday")}
                </p>
              </div>
              <div className="shrink-0 rounded-xl bg-white/15 px-3 py-1.5 text-center ring-1 ring-white/25">
                <p className="text-[8px] text-brand-200">صندلی</p>
                <p className="text-lg font-black leading-6 tabular">
                  {toPersianDigits(student.seatNo)}
                </p>
              </div>
            </div>
            <p className="mt-3 inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[9px] font-semibold ring-1 ring-white/20">
              <Icon name="ticket" className="h-3 w-3" />
              {membershipStatusText(
                student.membershipStart,
                student.membershipEnd,
                today.date,
              )}
            </p>
          </div>

          <div className="space-y-3 p-4">
            {expired ? (
              <Alert tone="error">
                اعتبار عضویت شما به پایان رسیده است. برای تمدید به پنل خود
                مراجعه کنید.
              </Alert>
            ) : null}

            {message ? (
              <Toast
                key={message.text}
                tone={message.tone === "success" ? "success" : "error"}
                position="bottom-left"
                autoHideMs={message.tone === "success" ? 4500 : 7000}
              >
                {message.text}
              </Toast>
            ) : null}

            {state.pendingAction ? (
              <Alert tone="warning">
                ثبت {state.pendingAction.startsWith("entry") ? "ورود" : "خروج"} شما
                در انتظار تایید مدیر است و پس از تایید در فهرست حاضران نمایش داده
                می‌شود.
              </Alert>
            ) : null}

            <TodayTimeline state={state} timeZone={today.timeZone} />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => entryAction && openPunch(entryAction)}
                disabled={!entryAction || sending || expired}
                className="flex h-16 flex-col items-center justify-center gap-1 rounded-lg bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-ink-200 disabled:text-ink-400"
              >
                <Icon name="clock" className="h-5 w-5" />
                <span className="text-sm font-extrabold">ثبت ورود</span>
              </button>
              <button
                type="button"
                onClick={() => exitAction && openPunch(exitAction)}
                disabled={!exitAction || sending || expired}
                className="flex h-16 flex-col items-center justify-center gap-1 rounded-lg bg-rose-600 text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-ink-200 disabled:text-ink-400"
              >
                <Icon name="logout" className="h-5 w-5" />
                <span className="text-sm font-extrabold">ثبت خروج</span>
              </button>
            </div>

            {sending ? (
              <p className="text-center text-[11px] font-semibold text-brand-700">
                در حال ثبت…
              </p>
            ) : state.completed ? (
              <p className="text-center text-[11px] font-semibold text-emerald-700">
                تعداد دفعات مجاز ورود/خروج شما در این روز به اتمام رسیده است
              </p>
            ) : (
              <p className="text-center text-[10px] text-ink-400">
                مرحله بعد: ثبت {entryAction ? "ورود" : "خروج"} — با کلیک، پنجرهٔ
                تعیین زمان باز می‌شود.
              </p>
            )}
          </div>
        </Card>

        {entryAction ? punchModal(entryAction) : null}
        {exitAction ? punchModal(exitAction) : null}

        <div className="mt-4 flex items-center justify-between text-[10px] text-ink-400">
          <Link to="/me" className="font-semibold text-brand-700 hover:underline">
            ورود به پنل
          </Link>
          <Badge tone="slate">صفحه اختصاصی کارت</Badge>
        </div>
      </main>
    </div>
  );
}
