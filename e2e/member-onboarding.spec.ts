import { expect, test } from "@playwright/test";
import { loginMember, seed, watchPageErrors } from "./helpers";

const receiptPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * A fresh registration must land inside the member panel, but every service
 * stays locked until a seat + payment receipt are submitted and the admin
 * approves the membership.
 */
test("new registration enters a locked panel and unlocks only via membership approval", async ({
  page,
}) => {
  const errors = watchPageErrors(page);
  await page.goto("/register");
  await page.locator("#firstName").fill("تازه");
  await page.locator("#lastName").fill("عضو");
  await page.locator("#nationalId").fill("0099000021");
  await page.locator("#phone").fill("09120000021");
  await page.locator("#grade").selectOption({ index: 1 });
  await page.locator("#school").fill("دبیرستان تست");
  await page.getByRole("button", { name: "ساخت حساب و ادامه" }).click();
  const review = page.getByRole("dialog");
  await expect(review).toBeVisible();
  await review.getByRole("button", { name: "ساخت حساب" }).click();

  await expect(page).toHaveURL(/\/me\/membership/);
  const membershipHeading = page.getByRole("heading", {
    name: "تمدید عضویت",
  });
  await expect(membershipHeading).toBeVisible();
  const lockedAlert = page
    .getByText("ابتدا عضویت خود را فعال کنید", { exact: true })
    .first();
  await expect(lockedAlert).toBeVisible();
  // The page title sits above the locked-membership notice.
  const headingBox = await membershipHeading.boundingBox();
  const alertBox = await lockedAlert.boundingBox();
  expect(headingBox!.y).toBeLessThan(alertBox!.y);
  // Panel sections are visible in the sidebar but locked.
  await expect(page.getByRole("link", { name: "ثبت حضور" })).toHaveCount(0);
  await expect(
    page.locator('[aria-disabled="true"]').filter({ hasText: "ثبت حضور" }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "تمدید عضویت" }).first(),
  ).toBeVisible();

  // Direct access to other sections is blocked and returns to the locked home.
  await page.goto("/me/attendance");
  await expect(page).toHaveURL(/\/me$/);
  const homeHeading = page.getByRole("heading", { name: "سلام تازه جان" });
  await expect(homeHeading).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "عضویت شما هنوز تایید نشده است" }),
  ).toBeVisible();
  const homeNotice = page
    .locator('[role="status"]')
    .filter({ hasText: "ابتدا عضویت خود را فعال کنید" })
    .first();
  await expect(homeNotice).toBeVisible();
  const backdrop = page.getByTestId("locked-dashboard-backdrop");
  await expect(backdrop).toHaveAttribute("aria-hidden", "true");
  const backdropStyle = await backdrop.evaluate((element) => {
    const style = window.getComputedStyle(element);
    return {
      filter: style.filter,
      pointerEvents: style.pointerEvents,
      inert: (element as HTMLElement).inert,
    };
  });
  expect(backdropStyle.filter).toContain("blur");
  expect(backdropStyle.pointerEvents).toBe("none");
  expect(backdropStyle.inert).toBe(true);
  const homeHeadingBox = await homeHeading.boundingBox();
  const homeNoticeBox = await homeNotice.boundingBox();
  expect(homeHeadingBox!.y).toBeLessThan(homeNoticeBox!.y);
  // The renewal button is vertically centered inside the notice.
  const renewLink = homeNotice.getByRole("link", { name: "تمدید عضویت" });
  const renewBox = await renewLink.boundingBox();
  const noticeCenter = homeNoticeBox!.y + homeNoticeBox!.height / 2;
  const renewCenter = renewBox!.y + renewBox!.height / 2;
  expect(Math.abs(noticeCenter - renewCenter)).toBeLessThanOrEqual(2);

  // The public hero attendance button must land on the locked dashboard for
  // an inactive membership instead of requesting /me/attendance.data.
  await page.goto("/");
  await page
    .getByRole("link", { name: "ثبت حضور", exact: true })
    .last()
    .click();
  await expect(page).toHaveURL(/\/me$/);
  expect(page.url()).not.toContain(".data");
  await expect(homeHeading).toBeVisible();

  await homeNotice.getByRole("link", { name: "تمدید عضویت" }).click();
  await expect(page).toHaveURL(/\/me\/membership/);

  // Membership API is blocked while unapproved.
  const punch = await page.request.post("/api/me/punch", {
    data: { action: "entry1" },
  });
  expect(punch.status()).toBe(403);
  expect(await punch.text()).toContain("ابتدا عضویت خود را تایید کنید");

  // Submit the seat + receipt; the panel stays locked while waiting for admin.
  await page.locator("#seatNo").fill("149");
  await page.locator("#receipt").setInputFiles({
    name: "receipt.png",
    mimeType: "image/png",
    buffer: receiptPng,
  });
  await page.getByRole("button", { name: "ارسال درخواست برای بررسی" }).click();
  await expect(page.getByText(/در صف بررسی مدیر/).first()).toBeVisible();

  // The legacy standalone /apply route is disabled and redirects into the panel.
  await page.goto("/apply");
  await expect(page).toHaveURL(/\/me\/membership/);
  expect(errors).toEqual([]);
});

test("renewal shows the configured card-to-card bank card and keeps history at the bottom", async ({
  page,
}) => {
  const errors = watchPageErrors(page);
  await loginMember(page, seed.members.e);
  await page.goto("/me/membership");

  const card = page.getByRole("img", { name: /بانک ملت/ });
  await expect(card).toBeVisible();
  await expect(card).toContainText("بانک ملت");
  await expect(card).toContainText("IR43 0120 0000 0000 0000 0000 01");
  await expect(card).toContainText("سرو آزمون");
  // Desktop renewal card keeps the bank preview and gains the 3D tilt effect.
  const tiltStage = page.locator(".sarv-tilt-stage");
  const tiltCard = tiltStage.locator(".sarv-tilt-card");
  await expect(tiltStage).toBeVisible();
  const transformBefore = await tiltCard.evaluate(
    (el) => getComputedStyle(el).transform,
  );
  await tiltStage.locator(".sarv-tilt-tr-1").hover();
  await expect
    .poll(() => tiltCard.evaluate((el) => getComputedStyle(el).transform))
    .not.toBe(transformBefore);
  const copyCardButton = page.getByRole("button", { name: "کپی شماره‌ی کارت" });
  const copyShebaButton = page.getByRole("button", { name: "کپی شماره‌ی شبا" });
  await expect(copyCardButton).toBeVisible();
  await expect(copyShebaButton).toBeVisible();
  // The Sheba button copies the compact IR-prefixed account number.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await copyShebaButton.click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("IR430120000000000000000001");
  // The vibefarsi holder-check note, expiry date and CVV2 stay hidden.
  await expect(page.getByText(/قبل از تأیید انتقال/)).toHaveCount(0);
  await expect(page.getByText(/تاریخ انقضا/)).toHaveCount(0);
  await expect(page.getByText(/CVV2/i)).toHaveCount(0);

  const formCard = page.locator("#membership-form-card");
  const history = page.getByRole("heading", { name: "سوابق درخواست‌ها" });
  await expect(formCard).toBeVisible();
  await expect(history).toBeVisible();
  // The card box sits above the seat-number field in the form column.
  const seatInput = page.locator("#seatNo");
  const cardBox = await card.boundingBox();
  const seatBox = await seatInput.boundingBox();
  expect(cardBox!.y).toBeLessThan(seatBox!.y);
  expect(cardBox!.x).toBeGreaterThanOrEqual(seatBox!.x - 1);
  const formBox = await formCard.boundingBox();
  const historyBox = await history.boundingBox();
  expect(historyBox!.y).toBeGreaterThanOrEqual(formBox!.y + formBox!.height);
  expect(errors).toEqual([]);
});

test("expired membership shows the expired locked dashboard with a blurred shell", async ({
  page,
}) => {
  const errors = watchPageErrors(page);
  await loginMember(page, seed.members.e);
  await page.goto("/me");

  await expect(
    page.getByRole("heading", {
      name: "اعتبار عضویت شما به پایان رسیده است",
    }),
  ).toBeVisible();
  // The header notification inbox carries the expiration notice even though
  // the rest of the panel is locked.
  await page.getByRole("button", { name: "اعلان‌ها" }).click();
  const inbox = page.getByRole("dialog", { name: "صندوق اعلان" });
  await expect(inbox).toBeVisible();
  await expect(inbox).toContainText("اعتبار عضویت شما به پایان رسیده است");
  await expect(inbox).toContainText("تمدید عضویت");
  await page.keyboard.press("Escape");
  await expect(inbox).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "عضویت شما هنوز تایید نشده است" }),
  ).toHaveCount(0);
  const card = page.getByTestId("locked-membership-card");
  await expect(card).toContainText(
    "پس از تایید، پنل شما مجدداً فعال می‌شود.",
  );
  await expect(
    page.getByText("عضویت شما هنوز تایید نشده است", { exact: true }),
  ).toHaveCount(0);

  const backdrop = page.getByTestId("locked-dashboard-backdrop");
  await expect(backdrop).toHaveAttribute("aria-hidden", "true");
  const backdropStyle = await backdrop.evaluate((element) => {
    const style = window.getComputedStyle(element);
    return {
      filter: style.filter,
      pointerEvents: style.pointerEvents,
      inert: (element as HTMLElement).inert,
    };
  });
  expect(backdropStyle.filter).toContain("blur");
  expect(backdropStyle.pointerEvents).toBe("none");
  expect(backdropStyle.inert).toBe(true);

  // The renewal page repeats the expired-panel copy above the form.
  await page.goto("/me/membership");
  await expect(
    page
      .locator('[role="status"]')
      .filter({ hasText: "پس از تایید، پنل شما مجدداً فعال می‌شود." })
      .first(),
  ).toBeVisible();

  // Locked members keep support and password change reachable; the rest of
  // the panel stays locked.
  await page.goto("/me");
  await expect(
    page.getByRole("link", { name: "تیکت پشتیبانی" }).first(),
  ).toBeVisible();
  await page.goto("/me/support");
  await expect(page).toHaveURL(/\/me\/support/);
  await expect(
    page.getByRole("heading", { name: "تیکت پشتیبانی" }).first(),
  ).toBeVisible();

  await page.goto("/me/password");
  await expect(page).toHaveURL(/\/me\/password/);
  await expect(
    page.getByRole("heading", { name: "تغییر رمز عبور" }),
  ).toBeVisible();

  // The floating support widget posts JSON to the legacy /apply route; that
  // must keep working even though the standalone onboarding flow redirects.
  const widgetTicket = await page.request.post("/apply.data", {
    headers: { origin: new URL(page.url()).origin },
    data: {
      intent: "create",
      subject: "پیگیری تمدید عضویت",
      body: "عضویت من منقضی شده و برای تمدید راهنمایی می‌خواهم.",
    },
  });
  expect(widgetTicket.status()).toBe(200);
  // React Router answers data requests in turbo-stream form; the created
  // ticket id in the payload proves the support action ran instead of the
  // onboarding redirect.
  expect(await widgetTicket.text()).toContain("ticketId");

  expect(errors).toEqual([]);
});
