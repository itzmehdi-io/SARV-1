import "@fontsource-variable/vazirmatn/index.css";
import {
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";

import type { Route } from "./+types/root";
import { SITE_NAME } from "./shared/constants";
import "./app.css";

export const links: Route.LinksFunction = () => [
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
];

export const meta: Route.MetaFunction = () => [
  { title: SITE_NAME },
  {
    name: "description",
    content: "سامانه هوشمند حضور و غیاب کمپ مطالعاتی دبیرستان شهید دستغیب 1",
  },
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
        />
        <meta name="theme-color" content="#0f766e" />
        <meta name="color-scheme" content="light" />
        <meta
          name="description"
          content="سامانه هوشمند حضور و غیاب کمپ مطالعاتی دبیرستان شهید دستغیب ۱"
        />
        <script src="/theme-init.js" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "خطایی رخ داد";
  let message = "مشکلی در بارگذاری صفحه پیش آمد. لطفاً دوباره تلاش کنید.";
  let status = 500;

  if (isRouteErrorResponse(error)) {
    status = error.status;
    if (error.status === 404) {
      title = "صفحه پیدا نشد";
      message = "آدرسی که وارد کرده‌اید وجود ندارد یا جابه‌جا شده است.";
    } else if (error.status === 401 || error.status === 403) {
      title = "دسترسی غیرمجاز";
      message = "شما اجازه مشاهده این بخش را ندارید.";
    } else if (error.status === 400) {
      title = "درخواست نامعتبر";
      message = "اطلاعات ارسال‌شده معتبر نیست.";
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-ink-100 px-4">
      <div className="w-full max-w-md rounded-3xl border border-ink-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100 text-3xl">
          ⚠️
        </div>
        <p className="mb-1 text-sm font-semibold text-brand-700">
          خطا {status}
        </p>
        <h1 className="text-xl font-bold text-ink-900">{title}</h1>
        <p className="mt-3 text-sm leading-7 text-ink-500">{message}</p>
        <Link
          to="/"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-brand-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-800"
        >
          بازگشت به صفحه اصلی
        </Link>
      </div>
    </main>
  );
}
