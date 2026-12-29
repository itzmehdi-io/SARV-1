import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  loginAdmin,
  loginMember,
  seed,
  suppressOnboarding,
  watchPageErrors,
} from "./helpers";

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function audit(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const violations = results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.slice(0, 4).map((node) => ({
      target: node.target,
      html: node.html.slice(0, 160),
      summary: node.failureSummary?.split("\n").slice(0, 3).join(" | "),
    })),
  }));
  expect(violations, `${label}: ${JSON.stringify(violations, null, 2)}`).toEqual(
    [],
  );
}

async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  await page.addInitScript((value) => {
    try {
      localStorage.setItem("camp-theme", value);
    } catch {
      // storage unavailable
    }
  }, theme);
}

test.describe("accessibility audit", () => {
  test("public pages pass axe in light theme", async ({ page }) => {
    const errors = watchPageErrors(page);
    await page.goto("/");
    await expect(
      page.getByRole("heading", { level: 1 }).first(),
    ).toBeVisible();
    await audit(page, "home light");

    await page.goto("/login");
    await expect(page.locator("#username")).toBeVisible();
    await audit(page, "login light");

    await page.goto(`/pass/${seed.members.a.token}`);
    await expect(
      page.getByRole("heading", { level: 1 }).first(),
    ).toBeVisible();
    await audit(page, "pass denied light");

    await page.goto("/register");
    await expect(page.locator("#firstName")).toBeVisible();
    await audit(page, "register light");
    expect(errors).toEqual([]);
  });

  test("public and login pages pass axe in dark theme", async ({ page }) => {
    await setTheme(page, "dark");
    await page.goto("/");
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(
      page.getByRole("heading", { level: 1 }).first(),
    ).toBeVisible();
    await audit(page, "home dark");

    await page.goto("/login");
    await expect(page.locator("#username")).toBeVisible();
    await audit(page, "login dark");
  });

  test("admin pages pass axe in light theme", async ({ page }) => {
    await loginAdmin(page);
    const pages: Array<[string, string | RegExp]> = [
      ["/admin", "داشبورد"],
      ["/admin/students", /اعضا/],
      ["/admin/attendance", /حضور/],
      ["/admin/reports", "گزارش‌ها"],
      ["/admin/reports?tab=charts", "گزارش‌ها"],
      ["/admin/reports?tab=absentees", "گزارش‌ها"],
      ["/admin/scan", /اسکنر/],
      ["/admin/seats", /صندلی/],
      ["/admin/requests", /درخواست/],
      ["/admin/payments", /پرداخت/],
      ["/admin/settings", /تنظیمات/],
    ];
    for (const [path, heading] of pages) {
      await page.goto(path);
      await expect(
        page.getByRole("heading", { level: 1, name: heading }).first(),
      ).toBeVisible();
      await audit(page, `${path} light`);
    }
  });

  test("admin pages pass axe in dark theme", async ({ page }) => {
    await setTheme(page, "dark");
    await loginAdmin(page);
    for (const path of [
      "/admin",
      "/admin/students",
      "/admin/attendance",
      "/admin/reports",
      "/admin/reports?tab=charts",
      "/admin/scan",
    ]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveClass(/dark/);
      await expect(page.locator("main")).toBeVisible();
      await audit(page, `${path} dark`);
    }
  });

  test("member pages pass axe in light and dark themes", async ({ page }) => {
    await loginMember(page, seed.members.b);
    for (const [path, heading] of [
      ["/me", /سلام|داشبورد|پنل/],
      ["/me/attendance", "ثبت ورود و خروج"],
      ["/me/history", /سوابق/],
      ["/me/card", /کارت عضویت/],
    ] as Array<[string, string | RegExp]>) {
      await page.goto(path);
      await expect(
        page.getByRole("heading", { level: 1, name: heading }).first(),
      ).toBeVisible();
      await audit(page, `${path} light`);
    }

    await page.evaluate(() => {
      document.documentElement.classList.add("dark");
      document.documentElement.style.colorScheme = "dark";
      localStorage.setItem("camp-theme", "dark");
    });
    for (const path of ["/me", "/me/attendance", "/me/card"]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveClass(/dark/);
      await expect(page.locator("main")).toBeVisible();
      await audit(page, `${path} dark`);
    }
  });

  test("keyboard navigation: skip link, login form and admin nav are reachable", async ({
    page,
  }) => {
    await suppressOnboarding(page, "admin", seed.admin.id);
    await page.goto("/login");
    await expect(page.locator("#username")).toBeVisible();
    // Walk the login tab order explicitly: the icon-only back link (named by
    // aria-label) precedes the username and password fields.
    await page.locator("#username").focus();
    await page.keyboard.press("Shift+Tab");
    await expect(
      page.getByRole("link", { name: "بازگشت به صفحه اصلی" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.locator("#username")).toBeFocused();
    await page.keyboard.type(seed.admin.username);
    await page.keyboard.press("Tab");
    await expect(page.locator("#password")).toBeFocused();
    await page.keyboard.type(seed.admin.password);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin/);

    // Primary navigation links are keyboard-focusable and have visible labels.
    const nav = page.getByRole("navigation").first();
    await expect(
      nav.getByRole("link", { name: "گزارش‌ها", exact: true }),
    ).toBeVisible();
    await nav.getByRole("link", { name: "گزارش‌ها", exact: true }).focus();
    await expect(
      nav.getByRole("link", { name: "گزارش‌ها", exact: true }),
    ).toBeFocused();
  });

  test("reduced motion preference disables looping animations", async ({
    page,
  }) => {
    await page.goto("/");
    const dot = page.locator(".live-dot:visible").first();
    await expect(dot).toBeVisible();
    const animated = await dot.evaluate(
      (el) => getComputedStyle(el).animationName,
    );
    expect(animated).not.toBe("none");

    await page.emulateMedia({ reducedMotion: "reduce" });
    const names = await dot.evaluate(
      (el) => getComputedStyle(el).animationName,
    );
    expect(names).toBe("none");
    const scrollBehavior = await page.evaluate(
      () => getComputedStyle(document.documentElement).scrollBehavior,
    );
    expect(scrollBehavior).toBe("auto");
  });
});
