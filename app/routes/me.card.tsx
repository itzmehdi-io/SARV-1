import type { Route } from "./+types/me.card";
import { Link } from "react-router";
import { requireStudent } from "~/.server/guards";
import { getSettings } from "~/.server/services/settings";
import { getStudent } from "~/.server/services/students";
import { ensureCardToken } from "~/.server/services/registrations";
import { todayLocalDate } from "~/shared/date";
import { membershipRangeText, membershipStatusText } from "~/shared/membership";
import { LinkButton, Card, PageHeader } from "~/components/ui";
import { Icon } from "~/components/icons";
import { MembershipCard } from "~/components/membership-card";
import { CopyButton } from "~/components/dui/copy-button";
import {
  CardCodeSwitch,
  useCardCodeType,
} from "~/components/card-code-switcher";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const [settings, student, token] = await Promise.all([
    getSettings(),
    getStudent(user.studentId),
    ensureCardToken(user.studentId),
  ]);
  if (!student) throw new Response("عضو پیدا نشد", { status: 404 });

  const origin = new URL(request.url).origin;
  return {
    student,
    campName: settings.campName,
    token,
    passUrl: token ? `${origin}/pass/${token}` : null,
    today: todayLocalDate(settings.timezone),
  };
}

export function meta() {
  return [{ title: "کارت عضویت | سامانه هوشمند حضور و غیاب" }];
}

export default function MembershipCardPage({ loaderData }: Route.ComponentProps) {
  const { student, campName, token, passUrl, today } = loaderData;
  const [codeType, setCodeType] = useCardCodeType();

  if (!token || !passUrl || student.seatNo <= 0) {
    return (
      <div>
        <PageHeader title="کارت عضویت" />
        <Card className="p-6 text-center" data-tour-id="membership-card-page">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <Icon name="ticket" className="h-6 w-6" />
          </span>
          <p className="mt-3 text-sm font-bold text-ink-800">
            کارت عضویت شما هنوز صادر نشده است
          </p>
          <p className="mx-auto mt-1 max-w-md text-[11px] leading-6 text-ink-500">
            پس از تایید درخواست ثبت نام و تعیین صندلی توسط مدیر، کارت عضویت با
            بارکد اختصاصی شما در این صفحه نمایش داده می‌شود.
          </p>
          <div className="mt-4 flex justify-center">
            <LinkButton to="/me/membership" icon="ticket">
              ثبت نام / تمدید عضویت
            </LinkButton>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <div className="no-print">
        <PageHeader
          title="کارت عضویت"
          description="این کارت را چاپ کنید یا روی گوشی نگه دارید. با اسکن بارکد یا کیوآر کد، صفحه ثبت سریع ورود و خروج باز می‌شود."
        />
      </div>

      <div className="no-print mx-auto mb-3 flex max-w-md flex-wrap items-center justify-between gap-2 rounded-2xl border border-ink-200 bg-white px-3 py-2">
        <span className="text-[11px] font-semibold text-ink-600">
          نوع کد روی کارت
        </span>
        <CardCodeSwitch value={codeType} onChange={setCodeType} />
      </div>

      <div className="print-root mx-auto max-w-md" data-tour-id="membership-card-page">
        <MembershipCard
          student={{
            firstName: student.firstName,
            lastName: student.lastName,
            nationalId: student.nationalId,
            seatNo: student.seatNo,
            grade: student.grade,
            school: student.school,
            membershipStart: student.membershipStart,
            membershipEnd: student.membershipEnd,
            token,
          }}
          campName={campName}
          passUrl={passUrl}
          codeType={codeType}
        />
        <div className="no-print mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-700 px-5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-800"
          >
            <Icon name="printer" className="h-4 w-4" />
            چاپ کارت
          </button>
        </div>
      </div>

      <div className="no-print mx-auto mt-4 max-w-md space-y-3">
        <div className="rounded-2xl border border-ink-200 bg-white p-4 text-[11px] leading-6 text-ink-600">
          <p className="font-bold text-ink-800">
            {membershipStatusText(
              student.membershipStart,
              student.membershipEnd,
              today,
            )}
          </p>
          <p className="mt-0.5 text-ink-500">
            {membershipRangeText(student.membershipStart, student.membershipEnd)}
          </p>
          <p className="mt-2">
            کد این کارت دائمی است و به صفحه ثبت سریع حضور شما وصل می‌شود. آن
            را در اختیار دیگران قرار ندهید.
          </p>
          <p className="mt-2">
            برای چاپ سیاه‌وسفید، در پنجره چاپ گزینه «Background graphics» را
            خاموش کنید؛ چیدمان کارت حفظ می‌شود.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <LinkButton to="/me" variant="outline" size="sm" icon="home">
            بازگشت به داشبورد
          </LinkButton>
          <CopyButton
            value={passUrl}
            label="کپی لینک ثبت سریع"
            copiedLabel="کپی شد"
            errorLabel="کپی نشد"
            size="sm"
          />
          <Link
            to={`/pass/${token}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-ink-300 bg-white px-3 text-xs font-bold text-ink-700 transition hover:border-brand-400 hover:text-brand-700"
          >
            <Icon name="ticket" className="h-4 w-4" />
            باز کردن صفحه ثبت سریع
          </Link>
        </div>
      </div>
    </div>
  );
}
