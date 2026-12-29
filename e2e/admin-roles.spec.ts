import { expect, test } from "@playwright/test";
import { loginAdmin, loginAdminAs, seed, watchPageErrors } from "./helpers";

test.describe("admin roles", () => {
  test("owner sees role badges and creates a multi-role admin", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginAdmin(page);
    await page.goto("/admin/admins");
    await expect(
      page.getByRole("heading", { name: "مدیران سامانه" }),
    ).toBeVisible();

    const table = page.locator("table");
    await expect(table.getByText(seed.admin.username)).toBeVisible();
    await expect(table.getByText("مدیر اصلی").first()).toBeVisible();

    await expect(table.getByText(seed.developer.username)).toBeVisible();
    await expect(table.getByText("توسعه‌دهنده").first()).toBeVisible();

    const managerRow = table.locator("tbody tr", {
      hasText: seed.manager.username,
    });
    await expect(managerRow.getByText("مدیر", { exact: true })).toBeVisible();
    await expect(managerRow.getByText("مراقب", { exact: true })).toBeVisible();

    const username = `ui-admin-${Date.now().toString(36)}`;
    const displayName = "مدیر ساخته‌شده";
    await page
      .getByRole("button", { name: "افزودن مدیر", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("افزودن مدیر جدید")).toBeVisible();

    await dialog.locator("#admin-username").fill(username);
    await dialog.locator("#admin-displayName").fill(displayName);
    await dialog.getByLabel("مراقب").check();
    await expect(dialog.getByLabel("حسابداری")).toBeVisible();
    await expect(dialog.getByText("حسابدار", { exact: true })).toHaveCount(0);
    await dialog.getByLabel("حسابداری").check();
    await dialog.locator("#admin-password").fill("Admin#Test2026");
    await dialog.locator("#admin-confirmPassword").fill("Admin#Test2026");
    await dialog
      .getByRole("button", { name: "افزودن مدیر", exact: true })
      .click();
    await expect(dialog).toBeHidden();

    const newRow = table.locator("tbody tr", { hasText: username });
    await expect(newRow).toBeVisible();
    await expect(newRow.getByText(displayName)).toBeVisible();
    for (const role of ["مدیر", "مراقب", "حسابداری"]) {
      await expect(newRow.getByText(role, { exact: true })).toBeVisible();
    }

    // The primary admin has access to every section, including the technical
    // issue reports inbox.
    const nav = page.getByRole("navigation").first();
    const technicalLink = nav.getByRole("link", { name: "گزارش‌های فنی" });
    await expect(technicalLink).toBeVisible();
    await technicalLink.click();
    await expect(page).toHaveURL(/\/admin\/technical-reports/);
    await expect(
      page.getByRole("heading", { name: "گزارش‌های فنی" }).first(),
    ).toBeVisible();
    await expect(
      page.getByText(seed.technicalReport.subject).first(),
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("developer sees technical reports, can add a custom role, and does not see the owner", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginAdminAs(page, seed.developer);

    const nav = page.getByRole("navigation").first();
    const technicalLink = nav.getByRole("link", {
      name: "گزارش‌های فنی",
    });
    await expect(technicalLink).toBeVisible();
    await technicalLink.click();
    await expect(page).toHaveURL(/\/admin\/technical-reports/);
    await expect(
      page.getByRole("heading", { name: "گزارش‌های فنی" }).first(),
    ).toBeVisible();
    await expect(page.getByText(seed.technicalReport.subject).first()).toBeVisible();

    await page.goto("/admin/admins");
    await expect(
      page.getByRole("heading", { name: "مدیران سامانه" }),
    ).toBeVisible();
    const table = page.locator("table");
    await expect(table.getByText(seed.developer.username)).toBeVisible();
    await expect(table.getByText(seed.admin.username)).toHaveCount(0);
    await expect(page.getByText(seed.admin.username)).toHaveCount(0);

    // Privileged roles are never offered to a non-owner.
    await page
      .getByRole("button", { name: "افزودن مدیر", exact: true })
      .click();
    let dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("مدیر اصلی", { exact: true })).toHaveCount(0);
    await expect(dialog.getByText("توسعه‌دهنده", { exact: true })).toHaveCount(0);
    await expect(dialog.getByLabel("مراقب")).toBeVisible();
    await dialog.getByRole("button", { name: "انصراف" }).click();
    await expect(dialog).toBeHidden();

    const roleName = `نقش تست ${Date.now().toString(36)}`;
    await page.getByRole("button", { name: "نقش جدید" }).click();
    dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator("#admin-role-name").fill(roleName);
    await dialog.getByRole("button", { name: "افزودن نقش" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(roleName, { exact: false }).first()).toBeVisible();

    await page
      .getByRole("button", { name: "افزودن مدیر", exact: true })
      .click();
    dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel(roleName)).toBeVisible();
    await dialog.getByRole("button", { name: "انصراف" }).click();
    await expect(dialog).toBeHidden();
    expect(errors).toEqual([]);
  });

  test("regular admin cannot manage admins or open the developer desk", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginAdminAs(page, seed.manager);
    const nav = page.getByRole("navigation").first();
    await expect(
      nav.getByRole("link", { name: "گزارش‌های فنی" }),
    ).toHaveCount(0);

    await page.goto("/admin/admins");
    await expect(
      page.getByRole("heading", { name: "مدیران سامانه" }),
    ).toBeVisible();
    const table = page.locator("table");
    await expect(table.getByText(seed.manager.username)).toBeVisible();
    await expect(table.getByText(seed.admin.username)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "افزودن مدیر", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: "نقش جدید" })).toHaveCount(0);

    await page.goto("/admin/support");
    await expect(
      page.getByRole("heading", { name: "تیکت پشتیبانی" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /گزارش‌های فنی/ })).toHaveCount(
      0,
    );
    await expect(page.getByText(seed.technicalReport.subject)).toHaveCount(0);

    const response = await page.goto("/admin/technical-reports");
    expect(response?.status()).toBe(403);
    expect(errors.filter((message) => !/403/.test(message))).toEqual([]);
  });
});
