import type { Route } from "./+types/admin.students.$id.card";
import { Link } from "react-router";
import { requireAdmin } from "~/.server/guards";
import { getStudent } from "~/.server/services/students";
import { ensureCardToken } from "~/.server/services/registrations";
import { getSettings } from "~/.server/services/settings";
import { Card } from "~/components/ui";
import { Icon } from "~/components/icons";
import { MembershipCard } from "~/components/membership-card";
import {
  CardCodeSwitch,
  useCardCodeType,
} from "~/components/card-code-switcher";

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireAdmin(request);
  const student = await getStudent(params.id);
  if (!student) throw new Response("عضو پیدا نشد", { status: 404 });

  const [settings, token] = await Promise.all([
    getSettings(),
    student.seatNo > 0 ? ensureCardToken(student.id) : Promise.resolve(null),
  ]);
  const origin = new URL(request.url).origin;

  return {
    student,
    campName: settings.campName,
    token,
    passUrl: token ? `${origin}/pass/${token}` : null,
  };
}

export function meta() {
  return [{ title: "چاپ کارت عضویت | سامانه هوشمند حضور و غیاب" }];
}

export default function AdminCardPrintPage({
  loaderData,
}: Route.ComponentProps) {
  const { student, campName, token, passUrl } = loaderData;
  const [codeType, setCodeType] = useCardCodeType();

  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link
          to={`/admin/students/${student.id}`}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-700 hover:underline"
        >
          <Icon name="chevron-right" className="h-3.5 w-3.5" />
          بازگشت به پروفایل عضو
        </Link>
        <p className="text-xs font-bold text-ink-700">
          چاپ کارت عضویت — {student.firstName} {student.lastName}
        </p>
      </div>

      {token && passUrl && student.seatNo > 0 ? (
        <>
          <div className="no-print mx-auto mb-3 flex max-w-md flex-wrap items-center justify-between gap-2 rounded-2xl border border-ink-200 bg-white px-3 py-2">
            <span className="text-[11px] font-semibold text-ink-600">
              نوع کد روی کارت
            </span>
            <CardCodeSwitch value={codeType} onChange={setCodeType} />
          </div>

          <div className="print-root mx-auto max-w-md">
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
        </>
      ) : (
        <Card className="mx-auto max-w-md p-6 text-center text-sm text-ink-600">
          برای این عضو هنوز صندلی تعیین نشده است؛ پس از تخصیص صندلی، کارت
          عضویت قابل چاپ است.
        </Card>
      )}
    </div>
  );
}
