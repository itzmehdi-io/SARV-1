import { expect, test } from "@playwright/test";
import {
  loginAdminAs,
  loginMember,
  seed,
  watchPageErrors,
} from "./helpers";

test.describe("technical issue reports", () => {
  test("member submits a report from the account menu and developer handles it", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginMember(page, seed.members.a);

    await page.getByRole("button", { name: /حساب کاربری/ }).click();
    const reportItem = page.getByRole("menuitem", { name: "گزارش مشکل" });
    await expect(reportItem).toBeVisible();
    await expect(reportItem).toHaveClass(/danger/);
    await reportItem.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: "گزارش مشکل" }),
    ).toBeVisible();
    await expect(dialog).toContainText("بخش فنی");
    await expect(dialog).toContainText("توسعه‌دهنده");

    const stamp = Date.now().toString(36);
    const subject = `مشکل تست ${stamp}`;
    const body = `توضیح کامل مشکل فنی برای توسعه‌دهنده ${stamp}`;
    await dialog.locator("#issue-report-subject").fill(subject);
    await dialog.locator("#issue-report-body").fill(body);
    await dialog.getByRole("button", { name: "ارسال گزارش" }).click();

    await expect(dialog.getByText("گزارش شما ثبت شد")).toBeVisible();
    await expect(dialog).toContainText("بخش فنی و توسعه‌دهنده");
    await dialog.locator("button", { hasText: "بستن" }).click();
    await expect(dialog).toBeHidden();

    // Until a developer/owner replies, the report stays out of the member's
    // own support tickets.
    await page.goto("/me/support");
    await expect(page.getByText(subject)).toHaveCount(0);

    await page.context().clearCookies();
    await loginAdminAs(page, seed.developer);
    const nav = page.getByRole("navigation").first();
    await nav.getByRole("link", { name: "گزارش‌های فنی" }).click();
    await expect(page).toHaveURL(/\/admin\/technical-reports/);
    await expect(
      page.getByRole("heading", { name: "گزارش‌های فنی" }).first(),
    ).toBeVisible();
    await expect(
      page.getByText(/پیام‌های ارسالی کاربران از بخش/),
    ).toHaveCount(0);
    await expect(page.getByText(seed.technicalReport.subject).first()).toBeVisible();

    const reportButton = page
      .locator("button", { hasText: subject })
      .first();
    await expect(reportButton).toBeVisible();
    await reportButton.click();
    await expect(page.getByText(body)).toBeVisible();

    const reply = `پاسخ توسعه‌دهنده ${stamp}`;
    const replyInput = page.getByLabel("پاسخ به گزارش فنی");
    await replyInput.fill(reply);
    await page.getByRole("button", { name: "ارسال پاسخ" }).click();
    // Wait for the action to finish and clear the composer before navigating
    // away; otherwise the in-flight reply request can be cancelled.
    await expect(replyInput).toHaveValue("");
    await expect(page.getByText(reply)).toBeVisible();

    // Once the developer replies, the thread appears in the member's tickets.
    await page.context().clearCookies();
    await loginMember(page, seed.members.a);
    await page.goto("/me/support");
    const memberTicket = page.locator("button", { hasText: subject }).first();
    await expect(memberTicket).toBeVisible();
    await memberTicket.click();
    await expect(page.getByText(body)).toBeVisible();
    await expect(page.getByText(reply)).toBeVisible();
    await expect(page.getByText("گزارش فنی").first()).toBeVisible();

    await page.context().clearCookies();
    await loginAdminAs(page, seed.developer);
    await page.goto("/admin/technical-reports");
    await page.locator("button", { hasText: subject }).first().click();
    await page.getByRole("button", { name: "بستن گزارش" }).click();
    await expect(
      page.getByText(/این گزارش بسته شده است/),
    ).toBeVisible();
    await expect(page.getByText("بسته‌شده").first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("technical reports stay hidden from members and non-developer admins", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginMember(page, seed.members.b);
    await page.goto("/me/support");
    await expect(page.getByText(seed.technicalReport.subject)).toHaveCount(0);

    await page.context().clearCookies();
    await loginAdminAs(page, seed.manager);
    await page.goto("/admin/support");
    await expect(
      page.getByRole("heading", { name: "تیکت پشتیبانی" }),
    ).toBeVisible();
    await expect(page.getByText(seed.technicalReport.subject)).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: /گزارش‌های فنی/ }),
    ).toHaveCount(0);

    const response = await page.goto("/admin/technical-reports");
    expect(response?.status()).toBe(403);
    expect(errors.filter((message) => !/403/.test(message))).toEqual([]);
  });
});
