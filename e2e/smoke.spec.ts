import { expect, test } from "@playwright/test";
import { loginAdmin, seed, watchPageErrors } from "./helpers";

test.describe("smoke", () => {
  test("health endpoint answers without caching", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("no-store");
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, status: "ok" });
  });

  test("remember me controls whether the login cookie persists", async ({
    page,
    context,
  }) => {
    async function signIn(remember: boolean) {
      await page.goto("/login");
      const checkbox = page.getByLabel("مرا به خاطر بسپار");
      await expect(checkbox).toBeVisible();
      if (remember) {
        await expect(checkbox).toBeChecked();
      } else {
        await checkbox.uncheck();
      }
      await page.locator("#username").fill(seed.admin.username);
      await page.locator("#password").fill(seed.admin.password);
      await page.getByRole("button", { name: "ورود به سامانه" }).click();
      await expect(page).toHaveURL(/\/admin$/);
      const cookie = (await context.cookies()).find(
        (item) => item.name === "camp_sid",
      );
      expect(cookie).toBeTruthy();
      return cookie!;
    }

    const persistent = await signIn(true);
    expect(persistent.expires).toBeGreaterThan(Date.now() / 1000);

    await context.clearCookies();
    const sessionOnly = await signIn(false);
    expect(sessionOnly.expires).toBe(-1);
  });

  test("wrong password is rejected and stays on login", async ({ page }) => {
    await page.goto("/login");
    await page.locator("#username").fill(seed.admin.username);
    await page.locator("#password").fill("definitely-wrong");
    await page.getByRole("button", { name: "ورود به سامانه" }).click();
    await expect(page.getByText("نام کاربری یا رمز عبور اشتباه است.")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("admin signs in and loads the dashboard without browser errors", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginAdmin(page);
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(page).toHaveURL(/\/admin$/);
    expect(errors).toEqual([]);
  });

  test("home hero links to attendance and registration", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("link", { name: "ثبت حضور", exact: true }).first(),
    ).toHaveAttribute("href", "/me/attendance");
    await expect(
      page.getByRole("link", { name: "ثبت نام", exact: true }).first(),
    ).toHaveAttribute("href", "/register");
    await expect(
      page.getByRole("link", { name: "ثبت ورود", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "ثبت خروج", exact: true }),
    ).toHaveCount(0);
  });

  test("register page shows the account creation heading and labeled back link", async ({
    page,
  }) => {
    await page.goto("/register");
    await expect(
      page.getByRole("heading", { name: "ساخت حساب کاربری" }),
    ).toBeVisible();
    const back = page.getByRole("link", { name: "بازگشت به صفحه اصلی" });
    await expect(back).toBeVisible();
    await expect(back).toContainText("بازگشت به صفحه اصلی");
  });

  test("404 page shows a large static status number without animation", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    const response = await page.goto("/this-page-does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "صفحه پیدا نشد" }),
    ).toBeVisible();
    const result = await page.evaluate(() => {
      const status = Array.from(document.querySelectorAll("p")).find(
        (element) => element.textContent?.trim() === "۴۰۴",
      );
      const glitchLayers = document.querySelectorAll(
        "[data-anim^='glitch']",
      ).length;
      const runningGlitch = document
        .getAnimations()
        .filter((animation) => {
          const name =
            (animation as CSSAnimation).animationName ??
            (animation as unknown as { animationName?: string }).animationName;
          return Boolean(name?.startsWith("glitch"));
        }).length;
      return {
        fontSize: status
          ? Number.parseFloat(getComputedStyle(status).fontSize)
          : 0,
        glitchLayers,
        runningGlitch,
      };
    });
    expect(result.fontSize).toBeGreaterThanOrEqual(60);
    expect(result.glitchLayers).toBe(0);
    expect(result.runningGlitch).toBe(0);
    await expect(page.locator("main")).not.toContainText("خطا");
    expect(
      errors.filter((text) => !/Failed to load resource.*404/.test(text)),
    ).toEqual([]);
  });

  test("thrown 404 errors use the same static 404 page", async ({ page }) => {
    const response = await page.goto("/pass/this-token-does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "صفحه پیدا نشد" }),
    ).toBeVisible();
    await expect(page.locator("[data-anim^='glitch']")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("خطا");
  });

  test("root document has a single meta description", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator('meta[name="description"]')).toHaveCount(1);
  });

  test("security headers lock down the document and camera stays blocked for other pages", async ({
    request,
  }) => {
    const response = await request.get("/login");
    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
    expect(response.headers()["x-frame-options"]).toBe("DENY");
    const csp = response.headers()["content-security-policy"];
    expect(csp).toContain("script-src");
    // On plain HTTP (dev server / LAN origin) forcing subresources to HTTPS
    // would make every stylesheet and script fail to load and leave the page
    // unstyled.
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(response.headers()["cache-control"]).toBe("no-store");

    // Behind the TLS-terminating proxy the directive is still sent.
    const httpsResponse = await request.get("/login", {
      headers: { "x-forwarded-proto": "https" },
    });
    expect(httpsResponse.headers()["content-security-policy"]).toContain(
      "upgrade-insecure-requests",
    );
    expect(httpsResponse.headers()["strict-transport-security"]).toContain(
      "max-age=15552000",
    );
  });
});
