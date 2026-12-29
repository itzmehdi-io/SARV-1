import "@fontsource-variable/vazirmatn/index.css";
import { useEffect } from "react";
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";

import type { Route } from "./+types/root";
import { SITE_NAME } from "./shared/constants";
import { toPersianDigits } from "./shared/persian";
import { NotFoundPage } from "./components/not-found-page";
import { LinkButton } from "./components/ui";
import "./app.css";

export const links: Route.LinksFunction = () => [
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
  {
    rel: "icon",
    href: "/icons/icon-192.png",
    type: "image/png",
    sizes: "192x192",
  },
  {
    rel: "apple-touch-icon",
    href: "/icons/apple-touch-icon.png",
    sizes: "180x180",
  },
  { rel: "manifest", href: "/manifest.webmanifest" },
];

export const meta: Route.MetaFunction = () => [
  { title: "سرو | سامانه هوشمند حضور و غیاب" },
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
        <meta name="theme-color" content="#0b2d5b" />
        <meta name="color-scheme" content="light" />
        <meta name="application-name" content="سرو" />
        <meta name="apple-mobile-web-app-title" content="سرو" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="description" content={SITE_NAME} />
        <script src="/theme-init.js" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        {/*
          Dedicated portal host for every overlay (menus, popovers, dialogs,
          toasts, tours). It sits directly under <body> and never creates a
          stacking context, so overlays compete only at the document root.
        */}
        <div id="overlay-root" />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  // Register the app-shell service worker in production builds only, after
  // the page has loaded so it never competes with first paint. Development
  // keeps no service worker so hot reload and dev assets are never stale.
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }
    let cancelled = false;
    const register = () => {
      if (cancelled) return;
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch(() => {
          // Registration can be unavailable (private mode, blocked storage);
          // the app continues to work online without it.
        });
    };
    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register, { once: true });
    }
    return () => {
      cancelled = true;
      window.removeEventListener("load", register);
    };
  }, []);
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  if (isRouteErrorResponse(error) && error.status === 404) {
    return <NotFoundPage />;
  }

  let title = "خطایی رخ داد";
  let message = "مشکلی در بارگذاری صفحه پیش آمد. لطفاً دوباره تلاش کنید.";
  let status = 500;

  if (isRouteErrorResponse(error)) {
    status = error.status;
    if (error.status === 401 || error.status === 403) {
      title = "دسترسی غیرمجاز";
      message = "شما اجازه مشاهده این بخش را ندارید.";
    } else if (error.status === 400) {
      title = "درخواست نامعتبر";
      message = "اطلاعات ارسال‌شده معتبر نیست.";
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-ink-100 px-4">
      <div className="w-full max-w-md rounded-2xl border border-ink-200 bg-card p-8 text-center shadow-card">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-warning-100 text-warning-700">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-6 w-6"
            aria-hidden="true"
          >
            <path d="M12 4.5 21 20H3L12 4.5z" />
            <path d="M12 10v4.5M12 17.2v.1" />
          </svg>
        </div>
        <p className="mt-3 text-5xl font-black leading-none tracking-tight text-ink-900">
          {toPersianDigits(String(status))}
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-ink-900">
          {title}
        </h1>
        <p className="mt-3 text-sm leading-7 text-ink-500">{message}</p>
        <LinkButton to="/" icon="home" className="mt-6">
          بازگشت به صفحه اصلی
        </LinkButton>
      </div>
    </main>
  );
}
