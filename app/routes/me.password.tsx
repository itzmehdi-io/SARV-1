import type { Route } from "./+types/me.password";
import {
  requireStudent,
  mutationGuard,
  fail,
  readJson,
  zodFieldErrors,
} from "~/.server/guards";
import { env } from "~/.server/env";
import { hashPassword, verifyPassword } from "~/.server/password";
import { encryptSecret } from "~/.server/password-vault";
import { clientIp, revokeSessionsFor } from "~/.server/session";
import { consumeRateLimit } from "~/.server/realtime/rate-limit";
import { passwordChangeSchema } from "~/shared/schemas";
import { toAsciiDigits } from "~/shared/persian";
import { Alert, Card, CardHeader, PageHeader } from "~/components/ui";
import { ChangePasswordForm } from "~/components/change-password-form";
import type { ActionResult } from "~/shared/types";

export async function loader({ request }: Route.LoaderArgs) {
  // Password change stays open to locked (unapproved/expired) members: a new
  // member on the default national-ID password must be able to replace it
  // before approval, so this route uses requireStudent, not the active guard.
  const user = await requireStudent(request);
  return { user };
}

export async function action({ request }: Route.ActionArgs) {
  const user = await requireStudent(request);
  const guard = mutationGuard(request);
  if (guard) return guard;

  const limit = await consumeRateLimit(
    `password:${user.studentId}:${clientIp(request)}`,
    5,
    10 * 60 * 1000,
  );
  if (!limit.allowed) {
    return fail("تعداد تلاش‌ها زیاد است. چند دقیقه بعد دوباره تلاش کنید.");
  }

  const body = await readJson(request);
  const parsed = passwordChangeSchema.safeParse(body);
  if (!parsed.success) {
    return fail("اطلاعات واردشده معتبر نیست.", zodFieldErrors(parsed.error));
  }

  const account = await env.DB.prepare(
    "SELECT password_hash FROM student_accounts WHERE student_id = ?",
  )
    .bind(user.studentId)
    .first<{ password_hash: string }>();
  if (!account) return fail("حساب پیدا نشد.");

  const currentOk =
    (await verifyPassword(
      parsed.data.currentPassword,
      account.password_hash,
    )) ||
    (toAsciiDigits(parsed.data.currentPassword) !==
      parsed.data.currentPassword &&
      (await verifyPassword(
        toAsciiDigits(parsed.data.currentPassword),
        account.password_hash,
      )));
  if (!currentOk) {
    return fail("رمز فعلی صحیح نیست.", {
      currentPassword: "رمز فعلی صحیح نیست.",
    });
  }

  const hash = await hashPassword(parsed.data.newPassword);
  const secret = encryptSecret(parsed.data.newPassword);
  await env.DB.prepare(
    `UPDATE student_accounts
     SET password_hash = ?, password_secret = ?, password_plain = NULL,
         is_default_password = 0, password_changed_at = ?
     WHERE student_id = ?`,
  )
    .bind(hash, secret, new Date().toISOString(), user.studentId)
    .run();

  await revokeSessionsFor("student", user.studentId, user.sessionId);
  return {
    ok: true as const,
    message: "رمز عبور با موفقیت تغییر کرد.",
  } satisfies ActionResult;
}

export function meta() {
  return [{ title: "تغییر رمز | سرو" }];
}

export default function ChangePassword({ loaderData }: Route.ComponentProps) {
  const { user } = loaderData;

  return (
    <div>
      <PageHeader title="تغییر رمز عبور" />

      {user.isDefaultPassword ? (
        <Alert
          tone="warning"
          className="mb-4"
          dismissible
          storageKey={`default-password:${user.sessionId}`}
        >
          رمز فعلی شما همان کد ملی است. لطفاً هرچه زودتر آن را تغییر دهید.
        </Alert>
      ) : null}

      <Card className="max-w-lg overflow-hidden" data-tour-id="password-card">
        <CardHeader
          title="تعیین رمز جدید"
          description="حداقل ۸ کاراکتر"
          icon="lock"
        />
        <div className="p-4 sm:p-5">
          <ChangePasswordForm />
        </div>
      </Card>

      <p className="mt-4 text-[0.625rem] leading-5 text-ink-500">
        پس از تغییر رمز، نشست‌های دیگر شما در دستگاه‌های دیگر بسته می‌شود.
      </p>
    </div>
  );
}
