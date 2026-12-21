import { useEffect, useState } from "react";
import { useJsonFetcher } from "~/lib/use-json";
import type { ActionResult } from "~/shared/types";
import { Button, Field, Input, Toast, toastKey } from "~/components/ui";
import { Icon } from "~/components/icons";

export function ChangePasswordForm({
  action,
  onSuccess,
}: {
  action?: string;
  onSuccess?: (message?: string) => void;
}) {
  const { fetcher, submit } = useJsonFetcher<ActionResult>();
  const [show, setShow] = useState(false);
  const busy = fetcher.state !== "idle";
  const result = fetcher.data;
  const fieldErrors = result && !result.ok ? result.fieldErrors : undefined;

  useEffect(() => {
    if (!result?.ok) return;
    onSuccess?.(result.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    submit(
      {
        currentPassword: String(form.get("currentPassword") ?? ""),
        newPassword: String(form.get("newPassword") ?? ""),
        confirmPassword: String(form.get("confirmPassword") ?? ""),
      },
      action,
    );
    formEl.reset();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {result?.ok && !onSuccess ? (
        <Toast key={toastKey(result)} tone="success">
          {result.message ?? "رمز عبور تغییر کرد."}
        </Toast>
      ) : result && !result.ok ? (
        <Toast key={toastKey(result)} tone="error" position="bottom-left" autoHideMs={7000}>
          {result.error}
        </Toast>
      ) : null}

      <Field
        label="رمز فعلی"
        htmlFor="currentPassword"
        required
        error={fieldErrors?.currentPassword}
      >
        <Input
          id="currentPassword"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          dir="ltr"
          className="text-left"
          required
        />
      </Field>

      <Field
        label="رمز جدید"
        htmlFor="newPassword"
        required
        error={fieldErrors?.newPassword}
        hint="حداقل ۸ کاراکتر؛ ترکیبی از حروف و اعداد انتخاب کنید."
      >
        <div className="relative">
          <Input
            id="newPassword"
            name="newPassword"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            dir="ltr"
            className="pl-10 text-left"
            required
          />
          <button
            type="button"
            onClick={() => setShow((value) => !value)}
            className="absolute left-2 top-2 rounded-lg p-1.5 text-ink-500 hover:bg-ink-100"
            aria-label={show ? "پنهان کردن رمز" : "نمایش رمز"}
          >
            <Icon name={show ? "eye-off" : "eye"} className="h-4.5 w-4.5" />
          </button>
        </div>
      </Field>

      <Field
        label="تکرار رمز جدید"
        htmlFor="confirmPassword"
        required
        error={fieldErrors?.confirmPassword}
      >
        <Input
          id="confirmPassword"
          name="confirmPassword"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          dir="ltr"
          className="text-left"
          required
        />
      </Field>

      <div className="flex items-center justify-end gap-2 border-t border-ink-100 pt-4">
        <Button type="submit" loading={busy} icon="lock">
          تغییر رمز
        </Button>
      </div>
    </form>
  );
}
