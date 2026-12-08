import type { Route } from "./+types/admin.cards";
import { requireAdmin } from "~/.server/guards";
import { listActiveCardStudents } from "~/.server/services/registrations";
import { getSettings } from "~/.server/services/settings";
import { toPersianDigits } from "~/shared/persian";
import { Badge, Card, PageHeader } from "~/components/ui";
import { Icon } from "~/components/icons";
import { MembershipCard } from "~/components/membership-card";
import { AutoPrint } from "~/components/auto-print";
import {
  CardCodeSwitch,
  useCardCodeType,
} from "~/components/card-code-switcher";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const [students, settings] = await Promise.all([
    listActiveCardStudents(),
    getSettings(),
  ]);
  const origin = new URL(request.url).origin;
  return {
    students: students.map((student) => ({
      ...student,
      passUrl: `${origin}/pass/${student.token}`,
    })),
    campName: settings.campName,
  };
}

export function meta() {
  return [{ title: "چاپ کارت عضویت اعضا | سامانه هوشمند حضور و غیاب" }];
}

type CardStudent = Awaited<ReturnType<typeof loader>>["students"][number];

function chunk<T>(items: T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    pages.push(items.slice(index, index + size));
  }
  return pages;
}

export default function AdminBulkCards({ loaderData }: Route.ComponentProps) {
  const { students, campName } = loaderData;
  const [codeType, setCodeType] = useCardCodeType();
  // Barcode cards are taller (the pass URL sits below the code), so 8 fit on an
  // A4 page. The square QR layout is shorter and fits 10.
  const perPage = codeType === "barcode" ? 8 : 10;
  const pages = chunk(students, perPage);

  return (
    <div>
      <AutoPrint />
      <div className="no-print">
        <PageHeader
          title="چاپ کارت عضویت اعضا"
          description="کارت عضویت تمام اعضای فعال و دارای صندلی، دقیقاً مشابه کارت عادی، در صفحات A4 چاپ میشود. در حالت بارکد ۸ کارت و در حالت کیوآر ۱۰ کارت در هر صفحه قرار میگیرد. در پنجره چاپ مرورگر، گزینه «ذخیره به عنوان PDF» را انتخاب کنید."
          actions={
            <Badge tone="green" dot>
              {toPersianDigits(students.length)} عضو فعال
            </Badge>
          }
        />
      </div>

      <div className="no-print mb-4 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-ink-200 bg-white px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold text-ink-600">نوع کد کارت</span>
          <CardCodeSwitch value={codeType} onChange={setCodeType} />
          <span className="text-[10px] text-ink-400">
            ({codeType === "barcode" ? "۸" : "۱۰"} کارت در هر صفحه)
          </span>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-700 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-brand-800"
        >
          <Icon name="printer" className="h-4 w-4" />
          چاپ / ذخیره به عنوان PDF
        </button>
      </div>

      {students.length > 0 ? (
        <div className="bulk-cards">
          {pages.map((page, pageIndex) => (
            <section
              key={pageIndex}
              className="bulk-card-page"
              data-per-page={perPage}
              aria-label={`صفحه ${toPersianDigits(pageIndex + 1)}`}
            >
              {chunk(page, 2).map((row, rowIndex) => (
                <div className="bulk-card-row" key={rowIndex}>
                  {row.map((student: CardStudent) => (
                    <div className="bulk-card-item" key={student.id}>
                      <div className="bulk-card-scale">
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
                            token: student.token,
                          }}
                          campName={campName}
                          passUrl={student.passUrl}
                          codeType={codeType}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </section>
          ))}
        </div>
      ) : (
        <Card className="p-6 text-center text-sm text-ink-600">
          هنوز عضو فعالی با صندلی تعیینشده وجود ندارد.
        </Card>
      )}
    </div>
  );
}
