import { expect, test } from "@playwright/test";
import { loginAdmin, loginMember, seed, watchPageErrors } from "./helpers";

/**
 * Approving a pending registration request: the request carries a receipt and
 * the admin sets the membership end date and the payment amount. Approval
 * assigns the seat, issues the card token and activates the member account.
 */
test.describe("registration requests", () => {
  test("admin approves the pending request and the new member can open the card", async ({
    browser,
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginAdmin(page);
    await page.goto(`/admin/requests/${seed.requestId}`);

    await expect(
      page.getByRole("heading", { name: "تایید و تعیین تاریخ پایان" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "تایید درخواست و تعیین تاریخ پایان" })
      .click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: "تعیین تاریخ پایان و ثبت پرداخت" }),
    ).toBeVisible();

    await dialog.locator("#approve-amount").fill("2000000");
    await dialog.getByRole("button", { name: "تایید و صدور کارت" }).click();

    await expect(dialog).toBeHidden();
    await expect(
      page.getByText(
        "درخواست تایید شد، پرداخت ثبت شد و کارت عضویت عضو صادر شد.",
      ),
    ).toBeVisible();
    // The loader revalidated: the pending action cards are replaced by the
    // result summary and the status reads «تایید شده».
    await expect(
      page.getByRole("button", { name: "تایید درخواست و تعیین تاریخ پایان" }),
    ).toHaveCount(0);
    await expect(page.getByText("نتیجه بررسی")).toBeVisible();
    await expect(page.getByText("تایید شده").first()).toBeVisible();
    expect(errors).toEqual([]);

    // The approved member (C, seeded with a pending request) can now sign in
    // and print a card carrying the assigned seat.
    const memberContext = await browser.newContext();
    const memberPage = await memberContext.newPage();
    const memberErrors = watchPageErrors(memberPage);
    await loginMember(memberPage, seed.members.c);
    await memberPage.goto("/me/card");
    await expect(memberPage.locator(".sarv-card")).toBeVisible();
    await expect(
      memberPage.getByText(`${seed.members.c.firstName} ${seed.members.c.lastName}`).first(),
    ).toBeVisible();
    await expect(
      memberPage.locator('.sarv-card [aria-label="شماره صندلی ۱۳"]'),
    ).toBeVisible();
    expect(memberErrors).toEqual([]);
    await memberContext.close();
  });
});
