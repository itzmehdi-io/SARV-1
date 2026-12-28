import { expect, test, type Page } from "@playwright/test";
import { loginAdmin, loginMember, seed, watchPageErrors } from "./helpers";

/** Replaces the native print dialog with a counter for assertions. */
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

test.describe("printable surfaces", () => {
  test("member card renders QR + barcode and its print button calls window.print", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await stubPrint(page);
    await loginMember(page, seed.members.a);
    await page.goto("/me/card");

    const card = page.locator(".sarv-card");
    await expect(card).toBeVisible();
    await expect(
      card.getByRole("img", {
        name: `بارکد عضویت ${seed.members.a.token}`,
      }),
    ).toBeVisible();
    // QR svg + barcode svg both rendered inside the card.
    expect(await card.locator("svg").count()).toBeGreaterThanOrEqual(2);
    expect(
      await card
        .locator("svg[aria-label^='بارکد عضویت']")
        .locator("rect, path, g")
        .count(),
    ).toBeGreaterThan(0);

    await page.getByRole("button", { name: "چاپ کارت" }).click();
    expect(await printCalls(page)).toBe(1);
    expect(errors).toEqual([]);
  });

  test("admin card print page sets a PDF-friendly title and prints the card", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await stubPrint(page);
    await loginAdmin(page);
    await page.goto(`/admin/students/${seed.members.a.id}/card`);

    const fullName = `${seed.members.a.firstName} ${seed.members.a.lastName}`;
    await expect(page).toHaveTitle(
      `سرو - چاپ کارت عضویت ${seed.members.a.firstName} ${seed.members.a.lastName}`,
    );
    await expect(page.getByText(`چاپ کارت عضویت — ${fullName}`)).toBeVisible();
    const card = page.locator(".sarv-card");
    await expect(card).toBeVisible();
    await expect(
      card.getByRole("img", {
        name: `بارکد عضویت ${seed.members.a.token}`,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "چاپ کارت" }).click();
    expect(await printCalls(page)).toBe(1);

    await page
      .getByRole("button", { name: "بازگشت به پروفایل عضو" })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/admin/students/${seed.members.a.id}$`),
    );
    expect(errors).toEqual([]);
  });

  test("seat map print page auto-opens print and keeps a manual reprint button", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await stubPrint(page);
    await loginAdmin(page);
    await page.goto("/admin/seats/print");

    await expect(
      page.getByRole("heading", { name: /چاپ چینش صندلی/ }),
    ).toBeVisible();
    await expect(page.locator(".seat-print-sheet").first()).toBeVisible();
    await expect(page.locator(".seat-print-sheet").first().getByText("سالن").first()).toBeVisible();

    // AutoPrint fires once fonts are ready.
    await expect.poll(() => printCalls(page), { timeout: 10_000 }).toBe(1);
    await page
      .getByRole("button", { name: "چاپ / ذخیره به عنوان PDF" })
      .click();
    expect(await printCalls(page)).toBe(2);
    expect(errors).toEqual([]);
  });
});
