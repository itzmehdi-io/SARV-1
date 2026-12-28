import { Link } from "react-router";
import { LinkButton } from "~/components/ui";
import { Icon } from "~/components/icons";
import { FillButton, GlitchText } from "~/components/animations";

/**
 * Branded 404 surface shared by the catch-all route and the root error
 * boundary, so every 404 (unknown URL or a loader throwing 404) gets the same
 * immediately-running glitch animation.
 */
export function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-ink-100 px-4">
      <div className="w-full max-w-md rounded-2xl border border-ink-200 bg-card p-8 text-center shadow-card">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-warning-100 text-warning-700">
          <Icon name="search" className="h-6 w-6" />
        </div>
        <div className="mt-3">
          <GlitchText
            trigger="always"
            duration={2.6}
            colors={["#d5483f", "#1b765c"]}
            className="text-5xl font-black leading-none tracking-tight text-ink-900"
          >
            ۴۰۴
          </GlitchText>
        </div>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-ink-900">
          صفحه پیدا نشد
        </h1>
        <p className="mt-2 text-xs leading-6 text-ink-500">
          آدرسی که وارد کرده‌اید وجود ندارد یا جابه‌جا شده است.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <LinkButton to="/" icon="home">
            صفحه اصلی
          </LinkButton>
          <FillButton asChild variant="outline" size="md">
            <Link to="/login" className="px-4 text-sm font-semibold">
              ورود به حساب
            </Link>
          </FillButton>
        </div>
      </div>
    </main>
  );
}
