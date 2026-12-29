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

  test("404 page glitch animation starts immediately on load", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    const response = await page.goto("/this-page-does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "صفحه پیدا نشد" }),
    ).toBeVisible();
    const result = await page.evaluate(() => {
      const layers = Array.from(
        document.querySelectorAll<HTMLElement>("[data-anim^='glitch']"),
      );
      const anims = layers.map((element) => {
        const style = getComputedStyle(element);
        return {
          name: style.animationName,
          delay: style.animationDelay,
          state: style.animationPlayState,
        };
      });
      const firstFrames = document
        .getAnimations()
        .map((animation) => {
          const name =
            (animation as CSSAnimation).animationName ??
            (animation as unknown as { animationName?: string }).animationName;
          if (!name?.startsWith("glitch")) return null;
          const frames =
            (animation.effect?.getKeyframes?.() ?? []) as Array<
              Record<string, unknown>
            >;
          return { name, firstClip: String(frames[0]?.clipPath ?? "") };
        })
        .filter((item): item is { name: string; firstClip: string } =>
          Boolean(item),
        );
      return { anims, firstFrames };
    });
    expect(result.anims.map((item) => item.name)).toEqual([
      "glitch-a",
      "glitch-b",
    ]);
    for (const anim of result.anims) {
      expect(anim.delay).toBe("0s");
      expect(anim.state).toBe("running");
    }
    expect(result.firstFrames).toHaveLength(2);
    for (const frame of result.firstFrames) {
      expect(frame.firstClip).not.toContain("100%");
    }
    expect(
      errors.filter((text) => !/Failed to load resource.*404/.test(text)),
    ).toEqual([]);
  });

  test("thrown 404 errors use the same animated 404 page", async ({ page }) => {
    const response = await page.goto("/pass/this-token-does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "صفحه پیدا نشد" }),
    ).toBeVisible();
    const animation = await page
      .locator("[data-anim='glitch-a']")
      .evaluate((element) => getComputedStyle(element).animationName);
    expect(animation).toBe("glitch-a");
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
