import { data, Link } from "react-router";
import { BrandLogo } from "~/components/shell";
import { LinkButton } from "~/components/ui";
import { Icon } from "~/components/icons";

export function meta() {
  return [{ title: "صفحه پیدا نشد | سامانه هوشمند حضور و غیاب" }];
}

// Keep the branded 404 page while returning a real 404 status for crawlers and
// clients that rely on HTTP semantics.
export function loader() {
  return data(null, { status: 404 });
}

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-ink-100 px-4">
      <div className="w-full max-w-md rounded-3xl border border-ink-200 bg-white p-8 text-center shadow-sm">
        <BrandLogo className="mb-6 justify-center" />
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
          <Icon name="search" className="h-6 w-6" />
        </div>
        <p className="text-sm font-bold text-brand-700">خطای ۴۰۴</p>
        <h1 className="mt-1 text-xl font-extrabold text-ink-900">صفحه پیدا نشد</h1>
        <p className="mt-2 text-xs leading-6 text-ink-500">
          آدرسی که وارد کرده‌اید وجود ندارد یا جابه‌جا شده است.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <LinkButton to="/" icon="home">
            صفحه اصلی
          </LinkButton>
          <Link to="/login" className="inline-flex h-11 items-center rounded-xl px-4 text-sm font-semibold text-ink-600 hover:bg-ink-100">
            ورود به حساب
          </Link>
        </div>
      </div>
    </main>
  );
}
