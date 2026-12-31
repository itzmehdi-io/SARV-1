import { expect, test, type Page } from "@playwright/test";
import {
  loginAdmin,
  loginMember,
  seed,
  watchPageErrors,
} from "./helpers";

/**
 * iPhone XR-sized viewport with touch. The form-control guard applies to
 * `max-width: 767px` and `pointer: coarse`; both are covered here.
 */
test.use({
  viewport: { width: 414, height: 896 },
  screen: { width: 414, height: 896 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
});

const TEXT_INPUT_EXCLUSIONS = new Set([
  "checkbox",
  "radio",
  "range",
  "hidden",
  "file",
  "color",
  "submit",
  "button",
  "reset",
  "image",
]);

async function visibleTextControls(page: Page) {
  return page.evaluate((excludedTypes) => {
    const excluded = new Set(excludedTypes);
    const nodes = Array.from(
      document.querySelectorAll<HTMLElement>(
        'input, select, textarea, [role="combobox"]',
      ),
    );
    return nodes.flatMap((element) => {
      if (
        element instanceof HTMLInputElement &&
        excluded.has(element.type)
      ) {
        return [];
      }
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      if (
        rect.width === 0 ||
        rect.height === 0 ||
        style.display === "none" ||
        style.visibility === "hidden"
      ) {
        return [];
      }
      return [
        {
          tag: element.tagName.toLowerCase(),
          id: element.id,
          name: element.getAttribute("name"),
          type:
            element.getAttribute("role") === "combobox"
              ? "combobox"
              : (element.getAttribute("type") ?? element.tagName.toLowerCase()),
          fontSize: Number.parseFloat(style.fontSize),
        },
      ];
    });
  }, Array.from(TEXT_INPUT_EXCLUSIONS));
}

async function expectNoBelow16pxControls(
  page: Page,
  label: string,
  minimumCount: number,
): Promise<void> {
  const controls = await visibleTextControls(page);
  expect(
    controls.length,
    `${label}: expected at least ${minimumCount} visible controls, got ${JSON.stringify(controls)}`,
  ).toBeGreaterThanOrEqual(minimumCount);
  const tooSmall = controls.filter((control) => control.fontSize < 15.99);
  expect(
    tooSmall,
    `${label}: controls smaller than 16px cause iOS focus zoom`,
  ).toEqual([]);
}

test.describe("mobile usability", () => {
  test("form controls render at 16px or more and pinch zoom stays enabled", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);

    await page.goto("/login");
    await expect(page.locator("#username")).toBeVisible();
    const viewportMeta = await page
      .locator('meta[name="viewport"]')
      .getAttribute("content");
    expect(viewportMeta).toContain("width=device-width");
    expect(viewportMeta).not.toMatch(/user-scalable\s*=\s*no/i);
    expect(viewportMeta).not.toMatch(/maximum-scale\s*=\s*1(\.0+)?\b/i);
    await expectNoBelow16pxControls(page, "login", 2);

    await page.goto("/register");
    await expect(page.locator("#firstName")).toBeVisible();
    await expectNoBelow16pxControls(page, "register", 5);

    // Member account menu -> issue report modal (input + textarea).
    await loginMember(page, seed.members.a);
    await page.getByRole("button", { name: /حساب کاربری/ }).click();
    await page.getByRole("menuitem", { name: "گزارش مشکل" }).click();
    const reportDialog = page.getByRole("dialog");
    await expect(
      reportDialog.getByRole("heading", { name: "گزارش مشکل" }),
    ).toBeVisible();
    for (const selector of ["#issue-report-subject", "#issue-report-body"]) {
      const fontSize = await reportDialog
        .locator(selector)
        .evaluate((element) =>
          Number.parseFloat(window.getComputedStyle(element).fontSize),
        );
      expect(fontSize).toBeGreaterThanOrEqual(16);
    }
    await expectNoBelow16pxControls(page, "issue report modal", 2);
    await page.keyboard.press("Escape");
    await expect(reportDialog).toBeHidden();

    // Admin manual attendance modal contains the composite Combobox input.
    await page.context().clearCookies();
    await loginAdmin(page);
    await page.goto("/admin/attendance");
    const openManual = page
      .getByRole("button", { name: "ثبت حضور", exact: true })
      .first();
    await expect(openManual).toBeVisible();
    await openManual.click();
    const attendanceDialog = page.getByRole("dialog");
    await expect(
      attendanceDialog.getByRole("heading", { name: "ثبت دستی حضور" }),
    ).toBeVisible();
    const comboboxFontSize = await attendanceDialog
      .locator("#att-student")
      .evaluate((element) =>
        Number.parseFloat(window.getComputedStyle(element).fontSize),
      );
    expect(comboboxFontSize).toBeGreaterThanOrEqual(16);
    await expectNoBelow16pxControls(page, "manual attendance modal", 1);

    expect(errors).toEqual([]);
  });

  test("expired dashboard alert stacks its renewal button below the message on mobile", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginMember(page, seed.members.e);
    await page.goto("/me");

    const notice = page
      .locator('[role="status"]')
      .filter({ hasText: "ابتدا عضویت خود را فعال کنید" })
      .first();
    await expect(notice).toBeVisible();
    const message = notice
      .locator("p")
      .filter({ hasText: "برای استفاده از پنل کاربری" })
      .first();
    const action = notice.getByRole("link", {
      name: "تمدید عضویت",
    });
    await expect(message).toBeVisible();
    await expect(action).toBeVisible();

    const messageBox = await message.boundingBox();
    const actionBox = await action.boundingBox();
    expect(actionBox!.y).toBeGreaterThanOrEqual(
      messageBox!.y + messageBox!.height - 1,
    );
    expect(actionBox!.width).toBeGreaterThan(200);

    // The warning icon sits inline on the title line instead of reserving a
    // separate column, so the message still reaches the alert's right edge.
    const contentRight = await notice.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      return (
        rect.right -
        Number.parseFloat(style.borderRightWidth) -
        Number.parseFloat(style.paddingRight)
      );
    });
    expect(
      Math.abs(messageBox!.x + messageBox!.width - contentRight),
    ).toBeLessThanOrEqual(1);
    const iconBox = await notice.locator("svg").first().boundingBox();
    expect(iconBox).toBeTruthy();
    expect(iconBox!.y).toBeLessThan(messageBox!.y);
    expect(errors).toEqual([]);
  });

  test("drawer menu uses the compact mobile width, text, icons and touch targets", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await loginAdmin(page);

    const viewport = page.viewportSize()!;
    const rootFontSize = await page.evaluate(() =>
      Number.parseFloat(
        window.getComputedStyle(document.documentElement).fontSize,
      ),
    );
    const expectedControlSize = Math.min(
      Math.max(viewport.width * 0.1, 2.25 * rootFontSize),
      2.75 * rootFontSize,
    );

    const menuButton = page.getByRole("button", { name: "باز کردن منو" });
    await expect(menuButton).toBeVisible();
    const menuBox = await menuButton.boundingBox();
    expect(
      Math.abs((menuBox?.width ?? 0) - expectedControlSize),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs((menuBox?.height ?? 0) - expectedControlSize),
    ).toBeLessThanOrEqual(1);

    await menuButton.click();
    const drawer = page.locator("#mobile-nav");
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveAttribute("role", "dialog");

    const drawerBox = await drawer.boundingBox();
    const expectedWidth = Math.min(15 * rootFontSize, viewport.width * 0.64);
    expect(Math.abs((drawerBox?.width ?? 0) - expectedWidth)).toBeLessThanOrEqual(
      2,
    );
    expect(drawerBox?.width ?? 0).toBeLessThan(viewport.width);

    const closeButton = drawer.getByRole("button", { name: "بستن منو" });
    const closeBox = await closeButton.boundingBox();
    expect(
      Math.abs((closeBox?.width ?? 0) - expectedControlSize),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs((closeBox?.height ?? 0) - expectedControlSize),
    ).toBeLessThanOrEqual(1);
    const closeIcon = await closeButton.locator("svg").boundingBox();
    expect(closeIcon?.width ?? 0).toBeGreaterThanOrEqual(16);
    expect(closeIcon?.height ?? 0).toBeGreaterThanOrEqual(16);

    const nav = drawer.getByRole("navigation", { name: "منوی اصلی" });
    const links = nav.locator("a");
    await expect(links.first()).toBeVisible();
    const linkCount = await links.count();
    expect(linkCount).toBeGreaterThanOrEqual(5);

    for (let index = 0; index < linkCount; index += 1) {
      const metrics = await links.nth(index).evaluate((link) => {
        const style = window.getComputedStyle(link);
        const rect = link.getBoundingClientRect();
        const icon = link.querySelector("svg");
        const iconRect = icon?.getBoundingClientRect();
        const label = link.querySelector<HTMLElement>(
          ".min-w-0.flex-1.truncate",
        );
        return {
          fontSize: Number.parseFloat(style.fontSize),
          height: rect.height,
          iconWidth: iconRect?.width ?? 0,
          iconHeight: iconRect?.height ?? 0,
          labelClipped: label ? label.scrollWidth > label.clientWidth + 1 : false,
        };
      });
      expect(metrics.fontSize).toBeGreaterThanOrEqual(14.5);
      expect(metrics.height).toBeGreaterThanOrEqual(44);
      expect(metrics.iconWidth).toBeGreaterThanOrEqual(17);
      expect(metrics.iconHeight).toBeGreaterThanOrEqual(17);
      expect(metrics.labelClipped).toBe(false);
    }

    await nav.getByRole("link", { name: "گزارش‌ها", exact: true }).click();
    await expect(drawer).toBeHidden();
    await expect(page).toHaveURL(/\/admin\/reports/);
    expect(errors).toEqual([]);
  });
});
