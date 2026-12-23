import { Icon, type IconName } from "../icons";
import type { OnboardingCard, PreviewKind } from "./types";
import { cn } from "../ui";
import { MembershipCard } from "../membership-card";

function Decor() {
  return (
    <>
      <div className="onboard-orb absolute -right-16 -top-20 h-56 w-56 rounded-full bg-brand-400/30 blur-3xl" />
      <div
        className="onboard-orb absolute -bottom-24 -left-14 h-64 w-64 rounded-full bg-info-400/20 blur-3xl"
        style={{ animationDelay: "-3.5s" }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-[0.16]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)",
          backgroundSize: "28px 28px",
          maskImage:
            "radial-gradient(circle at 50% 40%, #000 30%, transparent 78%)",
          WebkitMaskImage:
            "radial-gradient(circle at 50% 40%, #000 30%, transparent 78%)",
        }}
      />
    </>
  );
}

function Row({
  icon,
  label,
  value,
  tone = "slate",
  active = false,
}: {
  icon: IconName;
  label: string;
  value: string;
  tone?: "brand" | "green" | "amber" | "rose" | "slate";
  active?: boolean;
}) {
  const tones: Record<string, string> = {
    brand: "bg-brand-400/20 text-brand-100",
    green: "bg-success-400/20 text-success-200",
    amber: "bg-warning-400/20 text-warning-200",
    rose: "bg-danger-400/20 text-danger-200",
    slate: "bg-white/10 text-white/70",
  };
  return (
    <div className="flex items-center gap-2.5">
      <span
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
          tones[tone],
          active && "onboard-pulse",
        )}
      >
        <Icon name={icon} className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0 flex-1 truncate text-[0.625rem] font-medium text-white/70">
        {label}
      </span>
      <span className="text-[0.625rem] font-bold tabular text-white/90">
        {value}
      </span>
    </div>
  );
}

function TimelinePreview() {
  return (
    <div className="onboard-float relative w-full max-w-[260px] rounded-2xl border border-white/15 bg-white/10 p-3.5 shadow-2xl backdrop-blur-md">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[0.6875rem] font-bold text-white">
          وضعیت حضور امروز
        </span>
        <span className="flex items-center gap-1 rounded-full bg-success-400/20 px-2 py-0.5 text-[0.5625rem] font-bold text-success-200">
          <span className="live-dot h-1.5 w-1.5 rounded-full bg-success-300" />
          شنبه
        </span>
      </div>
      <div className="space-y-2.5">
        <Row icon="check" label="ورود اول" value="۰۷:۵۸" tone="green" active />
        <Row icon="logout" label="خروج اول" value="۱۲:۰۳" tone="slate" />
        <Row icon="clock" label="ورود دوم" value="—" tone="brand" />
        <Row icon="clock" label="خروج دوم" value="—" tone="slate" />
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="onboard-grow h-full w-1/2 rounded-full bg-gradient-to-l from-success-300 to-brand-300" />
      </div>
    </div>
  );
}

function PunchPreview() {
  return (
    <div className="relative w-full max-w-[260px]">
      <div className="onboard-float rounded-2xl border border-white/15 bg-white/10 p-3.5 shadow-2xl backdrop-blur-md">
        <div className="flex items-center justify-between">
          <span className="text-[0.625rem] font-medium text-white/60">
            ساعت کاری امروز
          </span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[0.5625rem] font-bold text-white/80">
            شنبه
          </span>
        </div>
        <p className="mt-1 text-lg font-extrabold tabular text-white">
          ۰۷:۰۰ — ۱۸:۰۰
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-success-500 py-3 text-center text-[0.6875rem] font-bold text-white shadow-lg shadow-success-500/30">
            ثبت ورود
          </div>
          <div className="rounded-xl border border-white/15 bg-white/5 py-3 text-center text-[0.6875rem] font-bold text-white/50">
            ثبت خروج
          </div>
        </div>
      </div>
      <div className="onboard-float-slow absolute -bottom-6 -left-3 flex items-center gap-1.5 rounded-xl border border-white/15 bg-navy-900/90 px-2.5 py-1.5 text-[0.5625rem] font-bold text-navy-200 shadow-xl">
        <Icon name="clock" className="h-3 w-3" />
        درخواست حضور شما تایید شد
      </div>
    </div>
  );
}

function CardPreview({
  userName,
  card,
}: {
  userName?: string;
  card?: OnboardingCard | null;
}) {
  // The real redesigned membership card, when the signed-in member has one.
  if (card) {
    return (
      <div className="onboard-float w-full max-w-[340px]">
        <MembershipCard
          student={card}
          passUrl={card.passUrl}
          blurName={card.blurName}
        />
      </div>
    );
  }
  const fullName = userName?.trim() || "عضو نمونه";
  const [firstName = "عضو", ...rest] = fullName.split(/\s+/);
  const sample: OnboardingCard = {
    firstName,
    lastName: rest.join(" "),
    nationalId: "0012345678",
    seatNo: 11,
    grade: "دهم",
    school: "دبیرستان شهید دستغیب",
    membershipStart: null,
    membershipEnd: null,
    token: "000123456789000123456789",
    passUrl: "/pass/000123456789000123456789",
    blurName: !userName?.trim(),
  };
  return (
    <div className="onboard-float w-full max-w-[340px]">
      <MembershipCard
        student={sample}
        passUrl={sample.passUrl}
        blurName={sample.blurName}
      />
    </div>
  );
}

function RequestsPreview() {
  const rows = [
    { name: "عضو نمونه ۱", kind: "تمدید", tone: "amber", label: "در انتظار" },
    { name: "عضو نمونه ۲", kind: "ثبت نام", tone: "sky", label: "رسید دارد" },
    { name: "عضو نمونه ۳", kind: "تمدید", tone: "green", label: "تایید شد" },
  ] as const;
  const toneClass: Record<string, string> = {
    amber: "bg-warning-400/20 text-warning-200",
    sky: "bg-info-400/20 text-info-200",
    green: "bg-success-400/20 text-success-200",
  };
  return (
    <div className="onboard-float w-full max-w-[270px] rounded-2xl border border-white/15 bg-white/10 p-3.5 shadow-2xl backdrop-blur-md">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[0.6875rem] font-bold text-white">
          درخواست‌ها
        </span>
        <span className="rounded-full bg-warning-400/20 px-2 py-0.5 text-[0.5625rem] font-bold text-warning-200">
          ۳ در انتظار
        </span>
      </div>
      <div className="space-y-2">
        {rows.map((row, rowIndex) => (
          <div
            key={row.name}
            className={cn(
              "flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-2.5 py-2",
              rowIndex === 0 && "onboard-pulse",
            )}
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-400/20 text-brand-100">
              <Icon name="ticket" className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[0.625rem] font-bold text-white blur-[3px] select-none">
                {row.name}
              </p>
              <p className="text-[0.5rem] text-white/50">{row.kind} عضویت</p>
            </div>
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[0.5rem] font-bold",
                toneClass[row.tone],
              )}
            >
              {row.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SeatsPreview() {
  const cells = [
    "present",
    "reserved",
    "empty",
    "present",
    "empty",
    "reserved",
    "reserved",
    "present",
    "empty",
    "empty",
    "reserved",
    "present",
    "empty",
    "reserved",
    "present",
    "present",
    "empty",
    "reserved",
    "reserved",
    "empty",
    "empty",
    "present",
    "reserved",
    "empty",
  ] as const;
  const tone: Record<string, string> = {
    present: "bg-success-400/80",
    reserved: "bg-warning-300/80",
    empty: "bg-white/10",
  };
  return (
    <div className="onboard-float w-full max-w-[270px] rounded-2xl border border-white/15 bg-white/10 p-3.5 shadow-2xl backdrop-blur-md">
      <div className="mb-2.5 flex items-center justify-between">
        <span className="text-[0.6875rem] font-bold text-white">
          سالن مطالعه ۱
        </span>
        <span className="text-[0.5625rem] font-bold text-success-200">
          ۲۴ حاضر
        </span>
      </div>
      <div className="grid grid-cols-6 gap-1.5">
        {cells.map((cell, i) => (
          <div
            key={i}
            className={cn(
              "aspect-square rounded-md ring-1 ring-inset ring-white/10",
              tone[cell],
              cell === "present" && i % 5 === 0 && "onboard-pulse",
            )}
          />
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3 text-[0.5rem] text-white/60">
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-success-400/80" />
          حاضر
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-warning-300/80" />
          رزرو
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-white/15" />
          خالی
        </span>
      </div>
    </div>
  );
}

function SupportPreview() {
  return (
    <div className="onboard-float w-full max-w-[270px] rounded-2xl border border-white/15 bg-white/10 p-3.5 shadow-2xl backdrop-blur-md">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[0.6875rem] font-bold text-white">
          ارتباط با پشتیبانی
        </span>
        <span className="rounded-full bg-brand-400/20 px-2 py-0.5 text-[0.5625rem] font-bold text-brand-100">
          ۲ تیکت فعال
        </span>
      </div>
      <div className="space-y-2">
        <div className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[0.625rem] font-bold text-white">
              مشکل در پرداخت
            </span>
            <span className="rounded-full bg-warning-400/20 px-1.5 py-0.5 text-[0.5rem] font-bold text-warning-200">
              در انتظار پاسخ
            </span>
          </div>
          <p className="mt-1 text-[0.5rem] text-white/55">
            دسته: حسابداری · TK-۱۰۰۲
          </p>
        </div>
        <div className="flex items-end gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-400/20 text-brand-100">
            <Icon name="message" className="h-3 w-3" />
          </span>
          <p className="rounded-2xl rounded-ss-md border border-white/10 bg-white/10 px-2.5 py-1.5 text-[0.5625rem] leading-4 text-white/85">
            سلام، مشکل شما بررسی شد.
          </p>
        </div>
        <div className="flex items-end justify-end">
          <p className="rounded-2xl rounded-se-md bg-brand-500/80 px-2.5 py-1.5 text-[0.5625rem] leading-4 text-white">
            ممنون از پیگیری‌تون
          </p>
        </div>
      </div>
    </div>
  );
}

function ReportsPreview() {
  const bars = [42, 68, 55, 88, 74, 96, 62];
  return (
    <div className="onboard-float w-full max-w-[270px] rounded-2xl border border-white/15 bg-white/10 p-3.5 shadow-2xl backdrop-blur-md">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[0.6875rem] font-bold text-white">
          گزارش هفتگی
        </span>
        <span className="flex items-center gap-1 rounded-full bg-success-400/20 px-2 py-0.5 text-[0.5rem] font-bold text-success-200">
          <Icon name="download" className="h-2.5 w-2.5" />
          XLSX
        </span>
      </div>
      <div className="flex h-24 items-end gap-1.5">
        {bars.map((height, i) => (
          <div
            key={i}
            className="onboard-bar flex-1 rounded-t-md bg-gradient-to-t from-brand-500/70 to-brand-200"
            style={{
              height: `${height}%`,
              animationDelay: `${i * 70}ms`,
            }}
          />
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-white/5 px-2 py-1.5">
          <p className="text-[0.5rem] text-white/50">مجموع حضور</p>
          <p className="text-[0.625rem] font-bold tabular text-white">
            ۱۲۸ ساعت
          </p>
        </div>
        <div className="rounded-lg bg-white/5 px-2 py-1.5">
          <p className="text-[0.5rem] text-white/50">اعضای فعال</p>
          <p className="text-[0.625rem] font-bold tabular text-white">۴۲ نفر</p>
        </div>
      </div>
    </div>
  );
}

export function Preview({
  kind,
  userName,
  card,
}: {
  kind: PreviewKind;
  userName?: string;
  card?: OnboardingCard | null;
}) {
  return (
    <div className="relative flex h-full min-h-[340px] w-full items-center justify-center overflow-hidden px-8 py-10">
      <Decor />
      <div className="relative z-10 flex w-full justify-center">
        {kind === "timeline" ? <TimelinePreview /> : null}
        {kind === "punch" ? <PunchPreview /> : null}
        {kind === "card" ? (
          <CardPreview userName={userName} card={card} />
        ) : null}
        {kind === "requests" ? <RequestsPreview /> : null}
        {kind === "seats" ? <SeatsPreview /> : null}
        {kind === "reports" ? <ReportsPreview /> : null}
        {kind === "support" ? <SupportPreview /> : null}
      </div>
    </div>
  );
}
