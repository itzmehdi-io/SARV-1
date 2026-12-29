import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { loginAdmin, seed, watchPageErrors } from "./helpers";
import {
  formatJalali,
  PERSIAN_WEEKDAYS,
  persianWeekdayIndex,
} from "../app/shared/date";
import { toPersianDigits } from "../app/shared/persian";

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

const WEEKLY_HEADERS = ["ورود ۱", "خروج ۱", "ورود ۲", "خروج ۲"];

function dayHeader(date: string): string {
  return `${PERSIAN_WEEKDAYS[persianWeekdayIndex(date)]} | ${formatJalali(date, "numeric")}`;
}

function timeCell(value: string): string {
  return toPersianDigits(value);
}

test.describe("weekly attendance register", () => {
  test("shows weekday | date headers, four slots per day, member rows and blank empty cells", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginAdmin(page);
    // Seed sessions exist for member A on today-2/today-1 and member B on
    // today-1. Stop at yesterday so later specs that punch "today" do not
    // change these cells.
    const from = daysBefore(seed.today, 2);
    const to = daysBefore(seed.today, 1);
    await page.goto(`/admin/reports?tab=weekly&from=${from}&to=${to}`);

    await expect(
      page.getByRole("tab", { name: "ثبت حضور و غیاب هفتگی" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "ثبت حضور و غیاب هفتگی" }).first(),
    ).toBeVisible();

    const table = page.getByRole("table", { name: "ثبت حضور و غیاب هفتگی" });
    await expect(table).toBeVisible();

    const dateHeaders = table
      .locator("thead tr")
      .first()
      .locator('th[colspan="4"]');
    await expect(dateHeaders).toHaveCount(2);
    expect(
      (await dateHeaders.allTextContents()).map((text) => text.trim()),
    ).toEqual([dayHeader(from), dayHeader(to)]);

    const slotHeaders = table.locator("thead tr").nth(1).locator("th");
    await expect(slotHeaders).toHaveCount(8);
    expect(
      (await slotHeaders.allTextContents()).map((text) => text.trim()),
    ).toEqual([...WEEKLY_HEADERS, ...WEEKLY_HEADERS]);

    const rowA = table.locator("tbody tr", {
      hasText: `${seed.members.a.firstName} ${seed.members.a.lastName}`,
    });
    await expect(rowA).toBeVisible();
    const cellsA = rowA.locator("td");
    await expect(cellsA).toHaveCount(8);
    expect(
      (await cellsA.allTextContents()).map((text) => text.trim()),
    ).toEqual([
      timeCell("08:05"),
      timeCell("09:30"),
      "",
      "",
      timeCell("08:00"),
      timeCell("10:30"),
      "",
      "",
    ]);

    const rowB = table.locator("tbody tr", {
      hasText: `${seed.members.b.firstName} ${seed.members.b.lastName}`,
    });
    await expect(rowB).toBeVisible();
    const cellsB = rowB.locator("td");
    await expect(cellsB).toHaveCount(8);
    const valuesB = (await cellsB.allTextContents()).map((text) =>
      text.trim(),
    );
    // The first day is empty for member B: truly blank, never a dash.
    expect(valuesB.slice(0, 4)).toEqual(["", "", "", ""]);
    expect(valuesB.slice(0, 4)).not.toContain("—");
    expect(valuesB.slice(4)).toEqual([
      timeCell("09:00"),
      timeCell("12:00"),
      "",
      "",
    ]);

    expect(errors).toEqual([]);
  });

  test("exports the weekly register as Excel and prints it with blank empty cells", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await stubPrint(page);
    await loginAdmin(page);
    const from = daysBefore(seed.today, 2);
    const to = daysBefore(seed.today, 1);

    await page.goto(`/admin/reports?tab=weekly&from=${from}&to=${to}`);
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "خروجی اکسل" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(
      `attendance-weekly-${from}_${to}.xlsx`,
    );
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const files = unzipSync(new Uint8Array(readFileSync(downloadPath!)));
    const sheetXml = strFromU8(files["xl/worksheets/sheet1.xml"]!);
    for (const date of [from, to]) {
      for (const slot of WEEKLY_HEADERS) {
        expect(sheetXml).toContain(
          `${dayHeader(date)} - ${slot}`,
        );
      }
    }
    // Blank cells are omitted from the sheet rather than filled with a dash.
    expect(sheetXml).not.toMatch(/<t[^>]*>\s*—\s*<\/t>/);

    await page.goto(`/admin/reports/print?tab=weekly&from=${from}&to=${to}`);
    await expect(page).toHaveTitle(/ثبت حضور و غیاب هفتگی/);
    const sheet = page.locator(".report-print-sheet");
    await expect(
      sheet.getByRole("heading", { name: "ثبت حضور و غیاب هفتگی" }).first(),
    ).toBeVisible();
    const table = sheet.locator("table.report-print-weekly");
    await expect(table).toBeVisible();

    const dateHeaders = table
      .locator("thead tr")
      .first()
      .locator('th[colspan="4"]');
    expect(
      (await dateHeaders.allTextContents()).map((text) => text.trim()),
    ).toEqual([dayHeader(from), dayHeader(to)]);
    const slotHeaders = table.locator("thead tr").nth(1).locator("th");
    expect(
      (await slotHeaders.allTextContents()).map((text) => text.trim()),
    ).toEqual([...WEEKLY_HEADERS, ...WEEKLY_HEADERS]);

    const rowB = table.locator("tbody tr", {
      hasText: `${seed.members.b.firstName} ${seed.members.b.lastName}`,
    });
    await expect(rowB).toBeVisible();
    const cellsB = rowB.locator("td");
    // Row layout: row number, name, seat, then four cells per day.
    for (const index of [3, 4, 5, 6]) {
      expect((await cellsB.nth(index).textContent())?.trim()).toBe("");
    }
    expect((await cellsB.nth(7).textContent())?.trim()).toBe(
      timeCell("09:00"),
    );
    expect((await cellsB.nth(8).textContent())?.trim()).toBe(
      timeCell("12:00"),
    );
    expect((await cellsB.nth(9).textContent())?.trim()).toBe("");
    expect((await cellsB.nth(10).textContent())?.trim()).toBe("");

    await expect.poll(() => printCalls(page), { timeout: 10_000 }).toBe(1);
    expect(errors).toEqual([]);
  });
});
