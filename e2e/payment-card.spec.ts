import { expect, test } from "@playwright/test";
import { loginAdmin, watchPageErrors } from "./helpers";

/**
 * Admin settings exposes the destination card for renewals and previews the
 * detected bank. The seeded card is preserved after the save round-trip so
 * later specs keep seeing the same seeded renewal card.
 */
test("admin settings saves the renewal card and detects its bank", async ({
  page,
}) => {
  const errors = watchPageErrors(page);
  await loginAdmin(page);
  await page.goto("/admin/settings");

  const form = page.locator("#settings-form");
  const number = form.locator("#paymentCardNumber");
  const sheba = form.locator("#paymentSheba");
  const holder = form.locator("#paymentCardHolder");
  await expect(number).toHaveValue("۶۱۰۴ ۳۳۱۲ ۳۴۵۶ ۷۸۹۰");
  await expect(sheba).toHaveValue("IR43 0120 0000 0000 0000 0000 01");
  await expect(holder).toHaveValue("سرو آزمون");
  await expect(form.getByText("بانک تشخیص داده‌شده: بانک ملت")).toBeVisible();

  // Typing a different BIN updates the detected bank live.
  await number.fill("۶۰۳۷۹۹۱۲۳۴۵۶۷۸۹۳");
  await expect(form.getByText("بانک تشخیص داده‌شده: بانک ملی")).toBeVisible();

  // Bank Melli uses the uploaded card artwork with the number overlaid.
  const preview = form.getByRole("img", { name: /بانک ملی/ });
  const artwork = preview.locator('img[src="/brand/bank-melli-card.webp"]');
  await expect(artwork).toBeVisible();
  await expect
    .poll(() =>
      artwork.evaluate(
        (el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth,
      ),
    )
    .toBeGreaterThan(0);
  await expect(preview.locator("svg")).toContainText("6037");
  await expect(preview.locator("svg")).toContainText("9912");
  // Sheba sits left-aligned under the number inside the upper band, without a label.
  await expect(preview.locator("svg")).toContainText(
    "IR43 0120 0000 0000 0000 0000 01",
  );
  await expect(preview.locator("svg")).not.toContainText("شبا");

  const newSheba = "IR880100000000000000000001";
  await sheba.fill(newSheba);
  await expect(sheba).toHaveValue("IR88 0100 0000 0000 0000 0000 01");
  await expect(preview.locator("svg")).toContainText(
    "IR88 0100 0000 0000 0000 0000 01",
  );

  const newHolder = "صاحب حساب آزمایشی";
  await holder.fill(newHolder);
  await expect(preview.locator("svg")).toContainText(newHolder);
  // The holder name stays inside the lower frosted band (y 839–923 in the 1571×1001 artwork).
  // getBBox reports the font's ascent/descent box, so allow the clip band edges.
  const holderBox = await preview
    .locator("svg text")
    .last()
    .evaluate((el) => {
      const box = (el as SVGGraphicsElement).getBBox();
      return { y: box.y, bottom: box.y + box.height };
    });
  expect(holderBox.y).toBeGreaterThanOrEqual(825);
  expect(holderBox.bottom).toBeLessThanOrEqual(924);

  await form.getByRole("button", { name: "ذخیره تنظیمات" }).click();
  await expect(page.getByText("تنظیمات با موفقیت ذخیره شد.")).toBeVisible();
  await page.reload();
  await expect(form.locator("#paymentCardNumber")).toHaveValue(
    "۶۰۳۷ ۹۹۱۲ ۳۴۵۶ ۷۸۹۳",
  );
  await expect(form.locator("#paymentSheba")).toHaveValue(
    "IR88 0100 0000 0000 0000 0000 01",
  );
  await expect(form.locator("#paymentCardHolder")).toHaveValue(newHolder);

  // Restore the seeded card for the rest of the suite.
  await form.locator("#paymentCardNumber").fill("۶۱۰۴۳۳۱۲۳۴۵۶۷۸۹۰");
  await form.locator("#paymentSheba").fill("IR430120000000000000000001");
  await form.locator("#paymentCardHolder").fill("سرو آزمون");
  await form.getByRole("button", { name: "ذخیره تنظیمات" }).click();
  await expect(page.getByText("تنظیمات با موفقیت ذخیره شد.")).toBeVisible();
  await page.reload();
  await expect(page.locator("#paymentCardNumber")).toHaveValue(
    "۶۱۰۴ ۳۳۱۲ ۳۴۵۶ ۷۸۹۰",
  );
  await expect(page.locator("#paymentSheba")).toHaveValue(
    "IR43 0120 0000 0000 0000 0000 01",
  );
  await expect(page.locator("#paymentCardHolder")).toHaveValue("سرو آزمون");
  expect(errors).toEqual([]);
});
