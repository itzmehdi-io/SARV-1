import { toPersianDigits } from "~/shared/persian";
import { Button, Field, cn } from "./ui";
import { DangerHoverButton } from "./animations";
import { Icon } from "./icons";
import { TimeInput24 } from "./time-input-24";

export type AttendanceTimeMode = "now" | "manual";

/**
 * Shared smart time picker used by the quick punch dialog and the admin
 * manual-attendance dialog. It switches between stamping the current moment
 * and entering a manual time with separate hour/minute fields.
 */
export function AttendanceTimePanel({
  isExit,
  recordedEntryTime,
  mode,
  onModeChange,
  currentTime,
  entryTime,
  onEntryTimeChange,
  exitTime,
  onExitTimeChange,
  allowOptionalExit = false,
  idPrefix,
}: {
  isExit: boolean;
  recordedEntryTime?: string | null;
  mode: AttendanceTimeMode;
  onModeChange: (mode: AttendanceTimeMode) => void;
  currentTime: string;
  entryTime: string;
  onEntryTimeChange: (value: string) => void;
  exitTime: string;
  onExitTimeChange: (value: string) => void;
  /** When entering attendance, also show an optional exit field. */
  allowOptionalExit?: boolean;
  idPrefix: string;
}) {
  const entryId = `${idPrefix}-entry`;
  const exitId = `${idPrefix}-exit`;

  return (
    <div className="space-y-4">
      {isExit && recordedEntryTime ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2.5">
          <div>
            <p className="text-[0.625rem] text-ink-500">ساعت ورود ثبت‌شده</p>
            <p className="mt-0.5 text-base font-extrabold text-ink-800 tabular">
              {toPersianDigits(recordedEntryTime)}
            </p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-card text-success-600 ring-1 ring-ink-200">
            <Icon name="login" className="h-4.5 w-4.5" />
          </span>
        </div>
      ) : null}

      <div>
        <p className="mb-1.5 text-[0.625rem] font-semibold text-ink-500">
          {isExit ? "زمان خروج" : "زمان ورود"}
        </p>
        <div
          role="group"
          aria-label={isExit ? "نوع زمان خروج" : "نوع زمان ورود"}
          className="grid grid-cols-2 gap-1 rounded-xl bg-ink-100 p-1 ring-1 ring-ink-200/70"
        >
          <button
            type="button"
            aria-pressed={mode === "now"}
            onClick={() => onModeChange("now")}
            className={cn(
              "rounded-lg px-3 py-2 text-xs font-bold transition",
              mode === "now"
                ? "bg-brand-700 text-white shadow-sm ring-1 ring-brand-700/30 dark:bg-brand-500 dark:text-brand-950 dark:ring-brand-300/40"
                : "text-ink-500 hover:bg-ink-50 hover:text-ink-800",
            )}
          >
            زمان حال
          </button>
          <button
            type="button"
            aria-pressed={mode === "manual"}
            onClick={() => onModeChange("manual")}
            className={cn(
              "rounded-lg px-3 py-2 text-xs font-bold transition",
              mode === "manual"
                ? "bg-brand-700 text-white shadow-sm ring-1 ring-brand-700/30 dark:bg-brand-500 dark:text-brand-950 dark:ring-brand-300/40"
                : "text-ink-500 hover:bg-ink-50 hover:text-ink-800",
            )}
          >
            زمان دستی
          </button>
        </div>
      </div>

      {mode === "now" ? (
        <div className="flex items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-card text-brand-700 ring-1 ring-brand-200">
            <Icon name="clock" className="h-4.5 w-4.5" />
          </span>
          <div>
            <p className="text-[0.625rem] text-brand-700">زمان لحظه ثبت</p>
            <p className="mt-0.5 text-base font-extrabold text-brand-900 tabular">
              {toPersianDigits(currentTime)}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {!isExit ? (
            <Field label="ساعت ورود" htmlFor={entryId} required>
              <TimeInput24
                id={entryId}
                value={entryTime}
                onChange={onEntryTimeChange}
                ariaLabel="ساعت ورود"
              />
            </Field>
          ) : null}
          {isExit || allowOptionalExit ? (
            <Field
              label={isExit ? "ساعت خروج" : "ساعت خروج (اختیاری)"}
              htmlFor={exitId}
              hint={isExit ? undefined : "اگر خالی بماند، فقط ورود ثبت می‌شود."}
              required={isExit}
            >
              {isExit || exitTime ? (
                <div className="flex flex-wrap items-center gap-2">
                  <TimeInput24
                    id={exitId}
                    value={exitTime}
                    onChange={onExitTimeChange}
                    ariaLabel="ساعت خروج"
                  />
                  {!isExit ? (
                    <DangerHoverButton
                      type="button"
                      size="xs"
                      onClick={() => onExitTimeChange("")}
                    >
                      پاک کردن
                    </DangerHoverButton>
                  ) : null}
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  icon="plus"
                  onClick={() => onExitTimeChange(currentTime)}
                >
                  افزودن خروج
                </Button>
              )}
            </Field>
          ) : null}
        </div>
      )}

      <p className="text-[0.625rem] leading-5 text-ink-500">
        {isExit
          ? ""
          : ""}
      </p>
    </div>
  );
}
