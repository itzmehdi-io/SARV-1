import { expect, test, type Page } from "@playwright/test";
import { loginAdmin, seed, watchPageErrors } from "./helpers";

async function stubPrint(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __printCalls?: number };
    w.__printCalls = 0;
    window.print = () => {
      w.__printCalls = (w.__printCalls ?? 0) + 1;
    };
  });
}

async function printCalls(page: Page): Promise<number> {
  return page.evaluate(
    () => (window as unknown as { __printCalls?: number }).__printCalls ?? 0,
  );
}

function daysBefore(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

test.describe("operational reports", () => {
  test("charts have their own report section with hourly density and weekly trend", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginAdmin(page);
    await page.goto("/admin/reports");

    await expect(page.getByRole("heading", { name: "گزارش‌ها" })).toBeVisible();
    // Charts used to sit inside the daily report; they now live in their own tab.
    await expect(
      page.getByRole("heading", { name: "تراکم حضور ساعتی" }),
    ).toHaveCount(0);

    await page.getByRole("tab", { name: "نمودارها" }).click();
    await expect(page).toHaveURL(/tab=charts/);
    await expect(
      page.getByRole("heading", { name: "نمودارهای حضور" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "تراکم حضور ساعتی" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "روند هفتگی حضور" }),
    ).toBeVisible();
    // Chart exposes its figures as an accessible chart with a data table.
    await expect(
      page.getByRole("img", { name: /نمودار تراکم حضور ساعتی/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("img", { name: /نمودار روند هفتگی حضور/ }),
    ).toBeVisible();
    const firstDetails = page.getByText("مشاهده داده‌های جدولی").first();
    await firstDetails.click();
    await expect(page.getByRole("table").first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("absentees tab lists a member who did not attend a clean past day and exports Excel", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginAdmin(page);
    const pastDate = daysBefore(seed.today, 5);
    await page.goto(`/admin/reports?tab=absentees&date=${pastDate}`);

    await expect(
      page.getByRole("heading", { name: /غایبان/ }).first(),
    ).toBeVisible();
    const table = page.locator("table").first();
    await expect(
      table.getByRole("link", {
        name: `${seed.members.a.firstName} ${seed.members.a.lastName}`,
      }),
    ).toBeVisible();
    await expect(table.getByText(`صندلی`).first()).toBeVisible();
    await expect(page.getByText("چاپ / PDF")).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "خروجی اکسل" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(
      `attendance-absentees-${pastDate}.xlsx`,
    );
    const path = await download.path();
    expect(path).toBeTruthy();

    expect(errors).toEqual([]);
  });

  test("daily print page auto-opens the print dialog with its table only", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await stubPrint(page);
    await loginAdmin(page);
    const pastDate = daysBefore(seed.today, 5);
    await page.goto(`/admin/reports/print?tab=daily&date=${pastDate}`);

    await expect(page).toHaveTitle(/گزارش روزانه حضور/);
    const sheet = page.locator(".report-print-sheet");
    await expect(sheet).toBeVisible();
    await expect(
      sheet.getByRole("heading", { name: "گزارش روزانه حضور" }),
    ).toBeVisible();
    await expect(
      sheet.getByRole("heading", { name: "تراکم حضور ساعتی" }),
    ).toHaveCount(0);
    await expect(sheet.locator(".report-print-table").first()).toBeVisible();

    await expect.poll(() => printCalls(page), { timeout: 10_000 }).toBe(1);
    await page
      .getByRole("button", { name: "چاپ / ذخیره به عنوان PDF" })
      .click();
    expect(await printCalls(page)).toBe(2);
    expect(errors).toEqual([]);
  });

  test("charts print page prints hourly density and weekly trend in their own report", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await stubPrint(page);
    await loginAdmin(page);
    const pastDate = daysBefore(seed.today, 5);
    await page.goto(`/admin/reports/print?tab=charts&date=${pastDate}`);

    await expect(page).toHaveTitle(/نمودارهای حضور/);
    const sheet = page.locator(".report-print-sheet");
    await expect(
      sheet.getByRole("heading", { name: "نمودارهای حضور" }),
    ).toBeVisible();
    await expect(
      sheet.getByRole("heading", { name: "تراکم حضور ساعتی" }),
    ).toBeVisible();
    await expect(
      sheet.getByRole("heading", { name: "روند هفتگی حضور" }),
    ).toBeVisible();
    await expect.poll(() => printCalls(page), { timeout: 10_000 }).toBe(1);
    expect(errors).toEqual([]);
  });

  test("daily print leaves missing entry and exit cells blank instead of a dash", async ({
    page,
  }) => {
    await stubPrint(page);
    await loginAdmin(page);
    // Use a day with no seeded or test-created punches so the assertion does
    // not depend on which specs have already used the shared member accounts.
    const cleanDate = daysBefore(seed.today, 3);
    await page.goto(`/admin/reports/print?tab=daily&date=${cleanDate}`);
    const sheet = page.locator(".report-print-sheet");

    for (const member of [seed.members.a, seed.members.b]) {
      const row = sheet.locator("tbody tr", {
        hasText: `${member.firstName} ${member.lastName}`,
      });
      await expect(row).toBeVisible();
      const cells = row.locator("td");
      for (const index of [4, 5, 6, 7]) {
        expect((await cells.nth(index).textContent())?.trim()).toBe("");
      }
    }
  });

  test("absentees print page lists absentees and prints on A4", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await stubPrint(page);
    await loginAdmin(page);
    const pastDate = daysBefore(seed.today, 5);
    await page.goto(`/admin/reports/print?tab=absentees&date=${pastDate}`);

    await expect(page).toHaveTitle(/گزارش غایبان/);
    const sheet = page.locator(".report-print-sheet");
    await expect(
      sheet.getByText(
        `${seed.members.a.firstName} ${seed.members.a.lastName}`,
      ),
    ).toBeVisible();
    await expect.poll(() => printCalls(page), { timeout: 10_000 }).toBe(1);
    expect(errors).toEqual([]);
  });

  test("reports print page is readable in dark mode", async ({ page }) => {
    await stubPrint(page);
    await page.addInitScript(() => {
      try {
        localStorage.setItem("camp-theme", "dark");
      } catch {
        // ignore
      }
    });
    await loginAdmin(page);
    await page.goto("/admin/reports/print?tab=daily");
    await expect(page.locator("html")).toHaveClass(/dark/);
    const heading = page.locator(".report-print-sheet h2");
    await expect(heading).toBeVisible();
    const color = await heading.evaluate((el) => getComputedStyle(el).color);
    // Paper stays dark-on-white even when the app is in dark mode.
    expect(color).toBe("rgb(24, 24, 27)");
  });
});
