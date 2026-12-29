import { expect, test } from "@playwright/test";
import { loginMember, seed, watchPageErrors } from "./helpers";

/**
 * Member self-service punch flow. Runs on member A, who is seeded with no
 * session today, so entry -> exit is deterministic. The database is shared
 * across spec files, so the assertions rely on the timeline state (always
 * present) rather than transient toasts.
 */
test.describe("member attendance", () => {
  test("punch dialog closes with Escape and returns focus", async ({ page }) => {
    await loginMember(page, seed.members.a);
    await page.goto("/me/attendance");

    const trigger = page.getByRole("button", { name: "ثبت ورود" });
    await expect(trigger).toBeEnabled();
    await trigger.focus();
    await trigger.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: "ثبت ورود" }),
    ).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("dashboard shows average attendance and the payment count beside the total", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginMember(page, seed.members.a);
    await page.goto("/me");

    const stats = page.locator('[data-tour-id="member-stats"]');
    await expect(
      stats.getByText("میانگین مدت حضور", { exact: true }).last(),
    ).toBeVisible();
    await expect(
      stats.getByText("تعداد پرداخت", { exact: true }),
    ).toHaveCount(0);
    await expect(
      stats.getByText("از مجموع ۱ پرداخت", { exact: true }).last(),
    ).toBeVisible();
    await expect(stats.getByText(/ساعت|دقیقه/).last()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("support ticket sends HEIC image attachments", async ({ page }) => {
    const errors = watchPageErrors(page);
    await loginMember(page, seed.members.a);
    await page.goto("/me/support");
    await page.getByRole("button", { name: "تیکت جدید" }).click();
    await page.locator("#ticket-subject").fill("پیوست HEIC");
    await page.locator("#ticket-body").fill("آزمایش ارسال تصویر HEIC");
    await page.getByRole("button", { name: "ارسال تیکت" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    await page.getByText("پیوست HEIC").first().click();
    await page.locator('input[type="file"]').setInputFiles({
      name: "photo.heic",
      mimeType: "image/heic",
      // Real HEIC magic bytes (ftyp box, major brand "heic") so the
      // server-side attachment allowlist stores it as image/heic.
      buffer: Buffer.concat([
        Buffer.from([0x00, 0x00, 0x00, 0x18]),
        Buffer.from("ftypheic", "ascii"),
        Buffer.from([0x00, 0x00, 0x00, 0x00]),
        Buffer.from("mif1heic", "ascii"),
      ]),
    });
    await expect(page.getByText("photo.heic")).toBeVisible();
    await page.getByRole("button", { name: "ارسال پاسخ" }).click();
    const attachment = page.getByRole("link", { name: /photo\.heic/ });
    await expect(attachment).toBeVisible();
    const href = await attachment.getAttribute("href");
    expect(href).toBeTruthy();
    const response = await page.request.get(href!);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("image/heic");
    expect(errors).toEqual([]);
  });

  test("member A signs in and records entry then exit", async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchPageErrors(page);
    await loginMember(page, seed.members.a);

    await page.goto("/me/attendance");
    await expect(
      page.getByRole("heading", { name: "ثبت ورود و خروج" }),
    ).toBeVisible();
    await expect(page.getByText("مرحله بعد: ورود")).toBeVisible();

    // The seed timezone is UTC. Self-service punches must be strictly ordered
    // by minute, so the entry is recorded with a manual time a little earlier
    // than the current UTC clock; the exit then uses the current time.
    let utcMinutes = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
    if (utcMinutes === 0) {
      // Just after UTC midnight there is no earlier minute today; wait for one.
      await page.waitForTimeout(61_000);
      utcMinutes = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
    }
    const earlier = Math.max(1, utcMinutes - 30);
    const hour = String(Math.floor(earlier / 60)).padStart(2, "0");
    const minute = String(earlier % 60).padStart(2, "0");

    // Entry: the action card opens the confirmation dialog; choose a manual
    // time and submit with the dialog's own button.
    await page.getByRole("button", { name: "ثبت ورود" }).click();
    const entryDialog = page.getByRole("dialog");
    await expect(entryDialog).toBeVisible();
    await expect(
      entryDialog.getByRole("heading", { name: "ثبت ورود" }),
    ).toBeVisible();
    await entryDialog.getByRole("button", { name: /ورود دستی زمان/ }).click();
    const timeGroup = entryDialog.getByRole("group", { name: "زمان ورود" });
    await timeGroup.getByLabel(/ساعت/).fill(hour);
    await timeGroup.getByLabel(/دقیقه/).fill(minute);
    await entryDialog.getByRole("button", { name: "ثبت ورود" }).click();
    await expect(entryDialog).toBeHidden();
    await expect(page.getByText("مرحله بعد: خروج")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "ثبت خروج", exact: true }),
    ).toBeEnabled();
    await expect(
      page.getByText("در انتظار ثبت").first(),
    ).toBeVisible();

    // Exit: same dialog pattern, then the timeline moves on to the second
    // entry slot.
    await page.getByRole("button", { name: "ثبت خروج" }).click();
    const exitDialog = page.getByRole("dialog");
    await expect(exitDialog).toBeVisible();
    await expect(
      exitDialog.getByRole("heading", { name: "ثبت خروج" }),
    ).toBeVisible();
    await exitDialog.getByRole("button", { name: "ثبت خروج" }).click();
    await expect(exitDialog).toBeHidden();
    await expect(
      page.getByRole("button", { name: "ثبت ورود", exact: true }),
    ).toBeEnabled();
    await expect(page.getByText("مرحله بعد: ورود")).toBeVisible();

    // The saved punches survive a reload.
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "ثبت ورود و خروج" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "ثبت ورود", exact: true }),
    ).toBeEnabled();
    await expect(page.getByText("مرحله بعد: ورود")).toBeVisible();
    await expect(page.locator('[data-tour-id="punch-timeline"]')).toContainText(
      "ورود اول",
    );
    await expect(page.locator('[data-tour-id="punch-timeline"]')).toContainText(
      "در انتظار ثبت",
    );

    expect(errors).toEqual([]);
  });
});
