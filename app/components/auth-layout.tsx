import type { ReactNode } from "react";
import type { AdminMessage } from "~/shared/types";
import { BrandLogo } from "./shell";
import { Icon } from "./icons";
import { UserMenu } from "./user-menu";
import { GuestAuthButtons } from "./guest-auth-buttons";

/**
 * Shared centred layout for the login and registration pages. A star-patterned
 * navy half and a plain dark-blue half split the page behind a form that stays
 * centred on the whole viewport.
 */
export function AuthLayout({
  children,
  wide = false,
  aside = true,
  account = null,
  messages = [],
}: {
  children: ReactNode;
  wide?: boolean;
  aside?: boolean;
  messages?: AdminMessage[];
  /**
   * Set on screens a signed-in member can still reach (e.g. the pending
   * registration step). The header then shows the account dropdown with the
   * panel link, theme switch and sign-out instead of loose buttons.
   */
  account?: {
    name: string;
    role: "admin" | "student";
    meta?: string | null;
  } | null;
}) {
  // Focused flow (seat + receipt): the form uses the full available width.
  if (!aside) {
    return (
      <main className="min-h-screen bg-ink-100 px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8">
        <div className="mx-auto w-full max-w-[96rem]">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <BrandLogo compact imgClassName="h-11 sm:h-12" />
            {account ? (
              <UserMenu
                role={account.role ?? "student"}
                name={account.name}
                meta={account.meta}
              />
            ) : (
              <GuestAuthButtons />
            )}
          </div>

          <div className="rounded-2xl border border-ink-200 bg-card p-5 shadow-card sm:p-6">
            {children}
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-white dark:bg-[#061226]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 start-0 w-full bg-navy lg:w-1/2"
      >
        <div className="sarv-stars absolute inset-0 opacity-[0.08]" />
      </div>
      <main className="relative z-10 flex min-h-screen flex-col items-center justify-center px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8">
        <div className={`w-full ${wide ? "max-w-[36rem]" : "max-w-[27rem]"}`}>
          {messages.length > 0 ? (
            <div className="mb-4 space-y-2">
              {messages.map((message) => {
                const tone =
                  message.label === "urgent"
                    ? "border-danger-200 bg-danger-50 text-danger-900"
                    : message.label === "important"
                      ? "border-warning-200 bg-warning-50 text-warning-900"
                      : "border-ink-200 bg-card text-ink-700";
                return (
                  <div
                    key={message.id}
                    className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-6 shadow-card ${tone}`}
                  >
                    <Icon
                      name="spark"
                      className="mt-0.5 h-4 w-4 shrink-0 opacity-70"
                    />
                    <p className="min-w-0 flex-1 whitespace-pre-wrap font-semibold">
                      {message.body}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : null}

          <div className="relative rounded-none p-0 shadow-none sm:rounded-[24px] sm:p-2 sm:shadow-2xl">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 hidden overflow-hidden rounded-[24px] sm:block"
            >
              <div className="absolute inset-y-0 start-0 w-1/2 bg-white dark:bg-[#061226]" />
              <div className="absolute inset-y-0 end-0 w-1/2 bg-navy">
                <div className="sarv-stars absolute inset-0 opacity-40" />
              </div>
            </div>
            <div className="relative rounded-2xl bg-card p-5 shadow-card sm:p-7">
              {children}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
