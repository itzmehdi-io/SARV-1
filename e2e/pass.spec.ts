import { expect, test } from "@playwright/test";
import { loginAdmin, loginMember, seed, watchPageErrors } from "./helpers";

/**
 * `/pass/:token` is the page printed on each card. A leaked link alone must
 * not be enough: guests are sent to login, other members are refused, and only
 * the card owner or an admin gets the punch panel.
 */
test.describe("/pass/:token access control", () => {
  test("a guest is refused and offered the login link", async ({ page }) => {
    await page.goto(`/pass/${seed.members.a.token}`);
    await expect(
      page.getByText("شما به این صفحه دسترسی ندارید"),
    ).toBeVisible();
    const loginLink = page.getByRole("link", { name: "ورود به حساب کاربری" });
    await expect(loginLink).toBeVisible();
    expect(await loginLink.getAttribute("href")).toBe(
      `/login?next=${encodeURIComponent(`/pass/${seed.members.a.token}`)}`,
    );
    // Nothing about the card owner is disclosed on the denied screen.
    await expect(
      page.getByText(`${seed.members.a.firstName} ${seed.members.a.lastName}`),
    ).toHaveCount(0);
  });

  test("a member cannot open another member's pass, but can open their own", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginMember(page, seed.members.b);

    await page.goto(`/pass/${seed.members.a.token}`);
    await expect(
      page.getByText("شما به این صفحه دسترسی ندارید"),
    ).toBeVisible();
    const ownLink = page.getByRole("link", { name: "صفحه ثبت سریع خودم" });
    await expect(ownLink).toHaveAttribute(
      "href",
      `/pass/${seed.members.b.token}`,
    );
    await expect(
      page.getByText(`${seed.members.a.firstName} ${seed.members.a.lastName}`),
    ).toHaveCount(0);

    await ownLink.click();
    await expect(page).toHaveURL(new RegExp(`/pass/${seed.members.b.token}$`));
    await expect(
      page
        .getByRole("main")
        .getByText(`${seed.members.b.firstName} ${seed.members.b.lastName}`),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "ثبت ورود" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "ثبت خروج" }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("the card owner opens their own pass", async ({ page }) => {
    await loginMember(page, seed.members.a);
    await page.goto(`/pass/${seed.members.a.token}`);
    await expect(
      page
        .getByRole("main")
        .getByText(`${seed.members.a.firstName} ${seed.members.a.lastName}`),
    ).toBeVisible();
    await expect(
      page.getByText("شما به این صفحه دسترسی ندارید"),
    ).toHaveCount(0);
    await expect(
      page.getByText("این صفحه را به‌عنوان مدیر باز کرده‌اید"),
    ).toHaveCount(0);
  });

  test("an admin opens any pass in admin mode", async ({ page }) => {
    const errors = watchPageErrors(page);
    await loginAdmin(page);
    await page.goto(`/pass/${seed.members.a.token}`);
    await expect(
      page.getByText("این صفحه را به‌عنوان مدیر باز کرده‌اید"),
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByText(`${seed.members.a.firstName} ${seed.members.a.lastName}`),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("an unknown token answers 404", async ({ page }) => {
    const response = await page.goto(
      "/pass/9999999999999999999999999999999999999999",
    );
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "صفحه پیدا نشد" }),
    ).toBeVisible();
  });
});
