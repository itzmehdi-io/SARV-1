# بازبینی دسترس‌پذیری (Accessibility)

این سند خلاصهٔ بازبینی دسترس‌پذیری، اصلاحات انجام‌شده و نحوهٔ اجرای تست‌هاست. معیار بازبینی WCAG 2.0/2.1 A و AA و WCAG 2.2 AA (برچسب‌های `wcag2a, wcag21a, wcag21aa, wcag22aa` در axe-core) است.

## تست خودکار

- فایل: `e2e/accessibility.spec.ts` (با `@axe-core/playwright`).
- صفحه‌های عمومی در تم روشن و تیره: `/`، `/login`، `/pass/:token` (صفحهٔ رد دسترسی) و `/register`.
- صفحه‌های مدیریت در تم روشن: `/admin`، `/admin/students`، `/admin/attendance`، `/admin/reports` (تب روزانه و غیبت‌ها)، `/admin/scan`، `/admin/seats`، `/admin/requests`، `/admin/payments`، `/admin/settings`.
- صفحه‌های مدیریت در تم تیره: داشبورد، اعضا، حضور و غیاب، گزارش‌ها و اسکنر.
- صفحه‌های عضو در تم روشن (`/me`، `/me/attendance`، `/me/history`، `/me/card`) و تیره (`/me`، `/me/attendance`، `/me/card`).
- ناوبری با صفحه‌کلید: لینک «پرش به محتوای اصلی» در پوستهٔ مدیریت، ترتیب Tab در فرم ورود (لینک بازگشت ← نام کاربری ← رمز عبور ← ارسال) و دسترسی‌پذیری لینک‌های منوی اصلی.
- احترام به `prefers-reduced-motion`: توقف انیمیشن‌های حلقه‌ای (`.live-dot`) و `scroll-behavior: auto`.

اجرا:

```bash
npm run build
npx playwright test e2e/accessibility.spec.ts
```

## اصلاحات انجام‌شده

| مورد | مشکل | اصلاح |
| --- | --- | --- |
| کنتراست تم تیره | نشان‌های هشدار (`bg-warning-400 text-warning-950`) در تم تیره کنتراست کافی نداشتند | override اختصاصی در `app/app.css` برای `.dark .bg-warning-400` و `.dark .text-warning-950` و استفاده از کلاس‌های trailing `!` در داشبورد |
| کنتراست متن توضیحی | متن `text-ink-500` روی پس‌زمینهٔ `bg-danger-50` در بخش پاک‌سازی تنظیمات نسبت ۴٫۳۷:۱ داشت | تغییر به `text-ink-600` در `app/routes/admin.settings.tsx` |
| نام قابل‌دسترس دکمه‌ها | تطابق نام قابل‌دسترس با متن قابل‌مشاهده در دکمهٔ حساب کاربری (حروف اول نام) و دکمهٔ جستجوی سریع (`Ctrl K`) | حروف اول با CSS (`::before` و `data-initials`) رسم شد و نام دکمهٔ جستجو شامل `Ctrl K` شد (`app/components/user-menu.tsx`، `app/components/admin-command-palette.tsx`، `app/app.css`) |
| سطح صفحهٔ رد دسترسی | عنوان صفحه با `<p>` نمایش داده می‌شد | تبدیل به `<h1>` در `app/routes/pass.$token.tsx` |
| ARIA تب‌ها | تب‌ها به پنلی اشاره می‌کردند که با `TabsContent` رندر نمی‌شد (`aria-controls` نامعتبر) | فقط برای تب‌هایی که `TabsContent` دارند `aria-controls` ست می‌شود (`app/components/ui/tabs.tsx`) |
| ناحیه‌های اسکرول‌شونده | نمودارها و نقشهٔ صندلی‌ها در عرض کم اسکرول افقی داشتند ولی قابل فوکوس با صفحه‌کلید نبودند | حذف `overflow-x-auto` از نمودارهای ریسپانسیو، افزودن `tabIndex=0` و نقش `region` با برچسب به جدول‌های نمودار و ناحیهٔ اسکرول نقشهٔ صندلی‌ها (`app/components/report-charts.tsx`، `app/components/seat-map.tsx`) |
| پرش به محتوا | پوستهٔ مدیریت لینک پرش به محتوای اصلی نداشت | افزودن skip link و `id="main-content"` روی `<main>` در `app/components/shell.tsx` |

## بررسی دستی

- ترتیب فوکوس صفحه‌کلید در فرم ورود، منوی کناری و دکمه‌های اصلی بدون تلهٔ فوکوس است؛ دیالوگ‌ها و منوهای بازشو با `Escape` بسته می‌شوند و فوکوس را برمی‌گردانند.
- حالت `prefers-reduced-motion: reduce` انیمیشن‌های تزئینی را متوقف می‌کند؛ در `app/app.css` بلوک مربوطه نگهداری می‌شود.
- تمام فرم‌ها برچسب متصل به فیلد دارند و خطاهای فیلد با `aria-invalid`/`aria-describedby` اعلام می‌شوند.
- نمودارهای گزارش علاوه بر نمایش گرافیکی، جدول دادهٔ قابل‌خواندن برای صفحه‌خوان و چاپ دارند.
