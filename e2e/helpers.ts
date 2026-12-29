import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Page } from "@playwright/test";

/**
 * Credentials and IDs come from `scripts/seed-e2e.ts`, which writes them next
 * to the throwaway e2e database before the server starts.
 */
export type AdminSeed = { id: string; username: string; password: string };

export type SeedData = {
  admin: AdminSeed;
  developer: AdminSeed;
  manager: AdminSeed;
  technicalReport: { id: string; subject: string; body: string };
  members: {
    a: {
      username: string;
      password: string;
      firstName: string;
      lastName: string;
      seatNo: number;
      token: string;
      id: string;
    };
    b: {
      username: string;
      password: string;
      firstName: string;
      lastName: string;
      seatNo: number;
      token: string;
      id: string;
    };
    c: {
      username: string;
      password: string;
      firstName: string;
      lastName: string;
      seatNo: number;
      token: string | null;
      id: string;
    };
    d: {
      username: string;
      password: string;
      firstName: string;
      lastName: string;
      seatNo: number;
      token: string;
      id: string;
    };
    e: {
      username: string;
      password: string;
      firstName: string;
      lastName: string;
      seatNo: number;
      token: string;
      id: string;
    };
  };
  requestId: string;
  today: string;
};

export const seed: SeedData = JSON.parse(
  readFileSync(resolve(process.cwd(), "e2e/.tmp/seed.json"), "utf8"),
);

/** Collects browser-reported errors (console.error + uncaught exceptions). */
export function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

export type Role = "admin" | "member";

/**
 * Marks the welcome and guided tours as seen for one account, so tests start
 * on the real page instead of clicking through the onboarding modal. The keys
 * mirror `app/components/onboarding/storage.ts` (v1).
 */
export async function suppressOnboarding(
  page: Page,
  role: Role,
  userId: string,
): Promise<void> {
  await page.addInitScript(
    ({ role: r, userId: id }) => {
      const base = "camp.tour.v1";
      const stamp = "2026-01-01T00:00:00.000Z";
      try {
        localStorage.setItem(`${base}.welcome.${r}.${id}`, stamp);
        localStorage.setItem(`${base}.done.${r}.${id}`, stamp);
        // One-off follow-up tours (member first-punch, ...) use a suffix.
        localStorage.setItem(`${base}.done.${r}.${id}.first-punch`, stamp);
      } catch {
        // Storage unavailable: nothing to suppress.
      }
    },
    { role, userId },
  );
}

export async function login(
  page: Page,
  username: string,
  password: string,
  onboarding?: { role: Role; userId: string },
): Promise<void> {
  if (onboarding) {
    await suppressOnboarding(page, onboarding.role, onboarding.userId);
  }
  await page.goto("/login");
  await page.locator("#username").fill(username);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "ورود به سامانه" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

export async function loginAdminAs(
  page: Page,
  account: AdminSeed,
): Promise<void> {
  await login(page, account.username, account.password, {
    role: "admin",
    userId: account.id,
  });
  await expect(page).toHaveURL(/\/admin/);
}

export async function loginAdmin(page: Page): Promise<void> {
  await loginAdminAs(page, seed.admin);
}

export async function loginMember(
  page: Page,
  member: { username: string; password: string; id: string },
): Promise<void> {
  await login(page, member.username, member.password, {
    role: "member",
    userId: member.id,
  });
  await expect(page).toHaveURL(/\/me/);
}
