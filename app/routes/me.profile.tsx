import type { Route } from "./+types/me.profile";
import { useEffect, useRef, useState } from "react";
import { requireStudent } from "~/.server/guards";
import { getStudent } from "~/.server/services/students";
import { getSettings } from "~/.server/services/settings";
import { formatJalali, localDateString } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import type { ReactNode } from "react";
import { Badge, Button, Card, CardHeader, Modal, PageHeader, Toast } from "~/components/ui";
import { Icon } from "~/components/icons";
import { formatNationalId } from "~/lib/format";
import { PhoneNumber } from "~/components/phone-number";
import { ChangePasswordForm } from "~/components/change-password-form";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const [student, settings] = await Promise.all([
    getStudent(user.studentId),
    getSettings(),
  ]);
  return {
    student: student ? { ...student, passwordPlain: null } : student,
    timeZone: settings.timezone,
  };
}

export function meta() {
  return [{ title: "پروفایل من | سامانه هوشمند حضور و غیاب" }];
}

export default function StudentProfile({ loaderData }: Route.ComponentProps) {
  const [passwordOpen, setPasswordOpen] = useState(false);
  // Occurrence ids so changing the password twice in a row shows the message
  // both times instead of reusing the hidden previous toast.
  const [passwordSuccess, setPasswordSuccess] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const toastSeq = useRef(0);
  const student = loaderData.student;
  const timeZone = loaderData.timeZone;
  if (!student) {
    return (
      <Card className="p-6 text-center text-sm text-ink-600">
        اطلاعات پروفایل یافت نشد.
      </Card>
    );
  }

  const rows: Array<{ label: string; value: ReactNode; icon: Parameters<typeof Icon>[0]["name"] }> = [
    { label: "نام", value: student.firstName, icon: "user" },
    { label: "نام خانوادگی", value: student.lastName, icon: "user" },
    { label: "کد ملی", value: formatNationalId(student.nationalId), icon: "shield" },
    { label: "شماره صندلی", value: toPersianDigits(student.seatNo), icon: "seat" },
    { label: "شماره تماس", value: <PhoneNumber value={student.phone} />, icon: "phone" },
    { label: "پایه تحصیلی", value: student.grade ?? "—", icon: "school" },
    { label: "مدرسه", value: student.school ?? "—", icon: "school" },
  ];

  return (
    <div>
      <PageHeader
        title="پروفایل من"
        description="اطلاعات ثبت‌شده شما در سامانه کمپ"
        actions={<Badge tone="green" dot>عضو فعال</Badge>}
      />

      <Card className="overflow-hidden" data-tour-id="profile-card">
        <CardHeader title="اطلاعات شخصی" icon="user" />
        <dl className="grid grid-cols-1 gap-px bg-ink-100 sm:grid-cols-2">
          {rows.map((row) => (
            <div key={row.label} className="relative bg-card px-4 py-3.5 ps-14">
              <span
                aria-hidden="true"
                className="absolute start-4 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl bg-brand-50 text-brand-700"
              >
                <Icon name={row.icon} className="h-4 w-4" />
              </span>
              <dt className="text-[0.625rem] font-medium text-ink-500">{row.label}</dt>
              <dd className="truncate text-sm font-semibold text-ink-800 tabular">{row.value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card className="mt-4 overflow-hidden" data-tour-id="profile-security">
        <CardHeader title="وضعیت حساب" icon="shield" />
        <div className="divide-y divide-ink-100">
          <div className="flex items-center justify-between gap-2 px-4 py-3">
            <span className="text-xs text-ink-600">نام کاربری</span>
            <span className="text-xs font-semibold text-ink-800 tabular">
              {formatNationalId(student.username)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 px-4 py-3">
            <span className="text-xs text-ink-600">رمز عبور</span>
            <Badge tone={student.isDefaultPassword ? "amber" : "green"}>
              {student.isDefaultPassword ? "پیش‌فرض (کد ملی)" : "تغییر یافته"}
            </Badge>
          </div>
          <div className="flex items-center justify-between gap-2 px-4 py-3">
            <span className="text-xs text-ink-600">آخرین ورود</span>
            <span className="text-xs text-ink-500">
              {student.lastLoginAt
                ? formatJalali(
                    localDateString(student.lastLoginAt, timeZone),
                    "weekday",
                  )
                : "—"}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 px-4 py-3">
            <span className="text-xs text-ink-600">تاریخ عضویت</span>
            <span className="text-xs text-ink-500">
              {formatJalali(localDateString(student.createdAt, timeZone))}
            </span>
          </div>
        </div>
        <div className="border-t border-ink-100 p-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full"
            icon="lock"
            onClick={() => setPasswordOpen(true)}
          >
            تغییر رمز
          </Button>
        </div>
      </Card>

      <p className="mt-4 text-[0.625rem] leading-5 text-ink-500">
        برای ویرایش اطلاعات شخصی با مدیر کمپ تماس بگیرید.
      </p>

      <Modal
        open={passwordOpen}
        onClose={() => setPasswordOpen(false)}
        title="تغییر رمز عبور"
        description="برای امنیت حساب، رمز پیش‌فرض را به یک رمز قوی تغییر دهید."
      >
        <ChangePasswordForm
          action="/me/password"
          onSuccess={(message) => {
            setPasswordOpen(false);
            setPasswordSuccess({
              id: ++toastSeq.current,
              text: message ?? "رمز عبور تغییر کرد.",
            });
          }}
        />
      </Modal>
      {passwordSuccess ? (
        <Toast key={`password-success-${passwordSuccess.id}`} tone="success">
          {passwordSuccess.text}
        </Toast>
      ) : null}
    </div>
  );
}
