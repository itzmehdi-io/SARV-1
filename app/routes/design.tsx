import * as React from "react";
import { Link } from "react-router";
import {
  IconArrowLeft,
  IconCalendar,
  IconCheck,
  IconClock,
  IconCloseCircle,
  IconCopy,
  IconDocumentText,
  IconHome,
  IconInfoCircle,
  IconRefresh,
  IconSettingGear,
  IconTickCircle,
  IconTrash,
} from "@devigner-ui/icons";

import { Badge } from "~/components/dui/badge";
import { ChartCard } from "~/components/dui/chart-card";
import { CommandPalette } from "~/components/dui/command-palette";
import { CopyButton } from "~/components/dui/copy-button";
import { DateRangePicker } from "~/components/dui/date-range-picker";
import { DeleteButton } from "~/components/dui/delete-button";
import { ExpandTabs } from "~/components/dui/expand-tabs";
import { FileDropzone } from "~/components/dui/file-upload";
import { FlipButton } from "~/components/dui/flip-button";
import { GooSwitch } from "~/components/dui/goo-switch";
import { InlineTimeEdit } from "~/components/dui/inline-time-edit";
import { KpiChart } from "~/components/dui/kpi-chart";
import { MagneticButton } from "~/components/dui/magnetic-button";
import { Tabs } from "~/components/dui/tabs";
import { Timeline } from "~/components/dui/timeline";

export function meta() {
  return [{ title: "گالری کاپوننت‌ها | سامانه حضور و غیاب" }];
}

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4 shadow-[0_18px_44px_-38px_rgba(15,23,42,0.6)] sm:p-5 dark:border-border dark:bg-background">
      <div className="mb-4">
        <h2 className="text-sm font-black text-ink-900 sm:text-base dark:text-foreground">
          {title}
        </h2>
        <p className="mt-1 text-[11px] leading-5 font-medium text-ink-400 sm:text-xs dark:text-muted-foreground">
          {note}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </section>
  );
}

const WEEK_SERIES = [
  { id: "sat", label: "شنبه", value: 41 },
  { id: "sun", label: "یکشنبه", value: 47 },
  { id: "mon", label: "دوشنبه", value: 38 },
  { id: "tue", label: "سه‌شنبه", value: 52 },
  { id: "wed", label: "چهارشنبه", value: 49 },
  { id: "thu", label: "پنجشنبه", value: 33 },
  { id: "fri", label: "جمعه", value: 12 },
];

export default function DesignGallery() {
  const [removable, setRemovable] = React.useState(["رسید", "صندلی ۱۲", "پایه دوازدهم"]);
  const [approved, setApproved] = React.useState(true);
  const [minutes, setMinutes] = React.useState(150);
  const [dropped, setDropped] = React.useState<string[]>([]);
  const [range, setRange] = React.useState<string>("—");

  return (
    <div className="min-h-screen bg-ink-100 dark:bg-background">
      <header className="border-b border-ink-200 bg-white dark:border-border dark:bg-background">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-brand-600 dark:text-brand-300">
              Devigner UI × سامانه حضور و غیاب
            </p>
            <h1 className="truncate text-base font-black text-ink-900 sm:text-lg dark:text-foreground">
              گالری کاپوننت‌ها
            </h1>
          </div>
          <Link
            to="/"
            className="ms-auto inline-flex items-center gap-1.5 rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs font-bold text-ink-700 transition hover:bg-ink-50 dark:border-border dark:bg-background dark:text-foreground dark:hover:bg-ink-800"
          >
            <IconArrowLeft className="size-4" />
            بازگشت به صفحه اصلی
          </Link>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-4 px-4 py-6 sm:grid-cols-2">
        <Section
          title="برچسب‌ها (Badge)"
          note="رنگ از یک `text-*` می‌آید؛ اندازه، آیکون، شمارنده، حالت نقطه‌چین و حذف‌شونده."
        >
          <Badge tone="neutral">خنثی</Badge>
          <Badge tone="success" icon={<IconCheck />}>
            حاضر
          </Badge>
          <Badge tone="warning" icon={<IconClock />}>
            در انتظار تایید
          </Badge>
          <Badge tone="danger" icon={<IconCloseCircle />}>
            رد شده
          </Badge>
          <Badge tone="info" icon={<IconInfoCircle />}>
            اطلاع‌رسانی
          </Badge>
          <Badge tone="success" size="sm" count={12}>
            تایید شده
          </Badge>
          <Badge tone="neutral" size="lg" dashed>
            بدون صندلی
          </Badge>
          <Badge tone="info" media={<IconTickCircle className="size-4" />}>
            مدیر اصلی
          </Badge>
        </Section>

        <Section
          title="دکمه‌ها"
          note="مغناطیسی (به سمت موس متمایل می‌شود)، فلیپ (برچسب می‌چرخد)، کپی و حذف تاییدشونده."
        >
          <MagneticButton href="/login" className="rounded-xl bg-ink-900 px-5 py-3 text-sm font-black text-white dark:bg-white dark:text-foreground">
            ثبت ورود
          </MagneticButton>
          <FlipButton
            variant="primary"
            iconRight={<IconArrowLeft />}
            iconMotion="slide"
            onClick={() => undefined}
          >
            ادامه
          </FlipButton>
          <CopyButton
            value="https://camp.example/pass/123456789012345678901234"
            label="کپی لینک کارت"
            copiedLabel="کپی شد"
            size="md"
          />
          <DeleteButton
            label="حذف رکورد"
            confirmLabel="مطمئنی؟"
            cancelLabel="انصراف"
            pendingLabel="در حال حذف…"
            doneLabel="حذف شد"
            onConfirm={() => new Promise((resolve) => setTimeout(resolve, 900))}
          />
        </Section>

        <Section
          title="ناوبری (Tabs / ExpandTabs)"
          note="تبلت‌های کپسولی با قرص لغزنده، و کاشی‌های آیکونی که باز می‌شوند."
        >
          <Tabs label="بازه" defaultValue="امروز" options={["امروز", "هفته", "ماه", "سال"]} />
          <ExpandTabs
            label="بخش‌ها"
            color="#0d9488"
            items={[
              { label: "خانه", icon: <IconHome /> },
              { label: "تقویم", icon: <IconCalendar />, badge: "۳" },
              { label: "اسناد", icon: <IconDocumentText /> },
              { label: "تنظیمات", icon: <IconSettingGear /> },
            ]}
          />
        </Section>

        <Section
          title="سوییچ و زمان (GooSwitch / InlineTimeEdit)"
          note="سوییچ با قطره‌ی مایع، و ویرایشگر زمان که به ساعت و دقیقه باز می‌شود."
        >
          <label className="flex items-center gap-3 text-sm font-bold text-ink-700 dark:text-foreground">
            <GooSwitch checked={approved} onCheckedChange={setApproved} size="md" />
            الزام تایید ورود و خروج
          </label>
          <div className="rounded-xl border border-ink-200 bg-ink-50 px-3 py-2 text-sm font-bold text-ink-700 dark:border-border dark:bg-background dark:text-foreground">
            مدت جلسه:
            <InlineTimeEdit
              value={minutes}
              onValueChange={setMinutes}
              hourUnit="ساعت"
              minuteUnit="دقیقه"
              hoursLabel="ساعت"
              minutesLabel="دقیقه"
              editLabel="ویرایش"
              saveLabel="ذخیره"
              className="ms-2"
            />
          </div>
        </Section>

        <Section
          title="آمار (KpiChart / ChartCard)"
          note="منحنی رشد خودش را می‌کشد و نوارها هنگام حرکت موس مقدارشان را نشان می‌دهند."
        >
          <div className="w-full">
            <KpiChart
              label="حضور ۷ روز اخیر"
              locale="fa-IR"
              data={WEEK_SERIES}
              formatPoint={(p, v) => `${v} نفر در ${p.label}`}
              className="w-full"
            />
          </div>
          <div className="w-full">
            <ChartCard
              title="پراکندگی حضور هفته"
              caption="نفر / روز"
              locale="fa-IR"
              data={WEEK_SERIES}
              className="w-full"
            />
          </div>
        </Section>

        <Section
          title="مسیر درخواست (Timeline)"
          note="مرحله‌ی فعال از ریل جدا می‌شود و خط پشت سرش خم می‌شود."
        >
          <div className="w-full">
            <Timeline
              className="w-full"
              defaultActiveId={1}
              steps={[
                { id: 0, label: "۱", title: "ثبت درخواست", description: "عضو فرم و رسید پرداخت را می‌فرستد" },
                { id: 1, label: "۲", title: "بررسی مدیر", description: "مبلغ، تاریخ و صندلی درخواستی تایید می‌شود" },
                { id: 2, label: "۳", title: "بازه اعتبار", description: "تاریخ شروع و پایان عضویت تعیین می‌شود" },
                { id: 3, label: "۴", title: "فعال‌سازی", description: "صندلی فعال و کارت بارکد صادر می‌شود" },
              ]}
            />
          </div>
        </Section>

        <Section
          title="بارگذاری فایل (FileDropzone)"
          note="برای رسید پرداخت و ورود اکسل اعضا؛ فایل فقط در حافظه مرورگر می‌ماند."
        >
          <div className="w-full">
            <FileDropzone
              accept="image/*,.xlsx"
              maxSize={5 * 1024 * 1024}
              label="رسید یا فایل اکسل را اینجا رها کنید"
              chooseLabel="انتخاب فایل"
              hint="JPG / PNG / WebP تا ۱ مگابایت، یا XLSX تا ۵ مگابایت"
              onFiles={(accepted) =>
                setDropped(accepted.map((f) => `${f.name} (${Math.round(f.size / 1024)} KB)`))
              }
            />
            {dropped.length > 0 && (
              <ul className="mt-3 space-y-1 text-[11px] font-bold text-ink-500 dark:text-muted-foreground">
                {dropped.map((name) => (
                  <li key={name} className="flex items-center gap-1.5">
                    <IconCheck className="size-3.5 text-success-600" />
                    {name}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Section>

        <Section
          title="پالت فرمان (CommandPalette)"
          note="جستجوی سریع بین صفحات؛ با صفحه‌های تو در تو و هایلایت لغزنده."
        >
          <div className="w-full">
            <CommandPalette
              label="جستجوی فرمان"
              className="w-full rounded-xl border border-ink-200 bg-white p-2 dark:border-border dark:bg-background"
              messages={{
                placeholder: "جستجو کنید…",
                empty: (q) => `چیزی با «${q}» پیدا نشد`,
                emptyPage: "اینجا چیزی نیست",
                back: (t) => `بازگشت از ${t}`,
                move: "جابه‌جایی",
                open: "باز کردن",
                goBack: "بازگشت",
                run: "اجرا",
              }}
              items={[
                {
                  label: "داشبورد",
                  group: "پنل مدیریت",
                  icon: <IconHome />,
                  description: "آمار امروز و حاضران",
                  onSelect: () => undefined,
                },
                {
                  label: "حضور و غیاب",
                  group: "پنل مدیریت",
                  icon: <IconClock />,
                  description: "ثبت دستی و تایید درخواست‌ها",
                  onSelect: () => undefined,
                },
                {
                  label: "تایید درخواست‌ها",
                  group: "پنل مدیریت",
                  icon: <IconTickCircle />,
                  shortcut: ["⌘", "R"],
                  onSelect: () => undefined,
                },
                {
                  label: "تنظیمات",
                  group: "پنل مدیریت",
                  icon: <IconSettingGear />,
                  description: "ساعت کاری، تاییدها و پاک‌سازی داده",
                  onSelect: () => undefined,
                },
                {
                  label: "تازه‌سازی داده‌ها",
                  group: "عملیات",
                  icon: <IconRefresh />,
                  onSelect: () => undefined,
                },
              ]}
            />
          </div>
        </Section>

        <Section
          title="بازه تاریخ (DateRangePicker)"
          note="تقویم میلادی با پیش‌فرض‌های آماده؛ برای گزارش‌های شمسی از تقویم خود پروژه استفاده می‌شود."
        >
          <div className="w-full">
            <DateRangePicker
              locale="fa-IR"
              title="بازه گزارش"
              startLabel="از تاریخ"
              endLabel="تا تاریخ"
              onValueChange={(r) =>
                setRange(
                  r
                    ? `${r.start.toLocaleDateString("fa-IR")} — ${r.end.toLocaleDateString("fa-IR")}`
                    : "—",
                )
              }
            />
            <p className="mt-3 text-[11px] font-bold text-ink-500 dark:text-muted-foreground">
              بازه انتخاب‌شده: {range}
            </p>
          </div>
        </Section>
      </main>

      <footer className="mx-auto max-w-6xl px-4 pb-8 text-center text-[11px] font-bold text-ink-400 dark:text-muted-foreground">
        این صفحه فقط برای پیش‌نمایش کاپوننت‌هاست و به‌زودی حذف می‌شود.
      </footer>
    </div>
  );
}
