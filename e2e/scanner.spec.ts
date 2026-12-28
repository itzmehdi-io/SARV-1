import { expect, test, type Page } from "@playwright/test";
import { loginAdmin, seed, watchPageErrors } from "./helpers";

async function openScanner(page: Page): Promise<void> {
  await loginAdmin(page);
  await page.goto("/admin/scan");
  await expect(
    page.getByRole("heading", { name: "اسکنر کارت اعضا" }),
  ).toBeVisible();
}

async function stubBarcodeCamera(page: Page, token: string): Promise<void> {
  await page.addInitScript((rawToken: string) => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, 64, 64);
    }
    const stream = (
      canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }
    ).captureStream?.(5);
    if (!stream) throw new Error("captureStream unavailable");
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => stream,
      },
    });
    class FakeBarcodeDetector {
      static async getSupportedFormats() {
        return ["qr_code", "code_128"];
      }
      async detect() {
        const current = (window as unknown as { __scanToken?: string | null })
          .__scanToken;
        return current ? [{ rawValue: current }] : [];
      }
    }
    const w = window as unknown as {
      BarcodeDetector?: unknown;
      __scanToken?: string | null;
    };
    w.BarcodeDetector = FakeBarcodeDetector;
    w.__scanToken = rawToken;
  }, token);
}

async function stubLinearBarcodeCamera(
  page: Page,
  token: string,
): Promise<void> {
  await page.evaluate(async (rawToken: string) => {
    const JsBarcode = (window as unknown as {
      JsBarcode: (
        element: Element,
        value: string,
        options: Record<string, unknown>,
      ) => void;
    }).JsBarcode;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    document.body.appendChild(svg);
    JsBarcode(svg, rawToken, {
      format: "CODE128",
      displayValue: false,
      height: 24,
      width: 0.667,
      margin: 0,
      background: "#ffffff",
      lineColor: "#000000",
    });
    const xml = new XMLSerializer().serializeToString(svg);
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("barcode image failed"));
      image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
    });
    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2d context unavailable");
    ctx.fillStyle = "#f3f4f6";
    ctx.fillRect(0, 0, 1280, 720);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(300, 140, 680, 440);
    ctx.save();
    ctx.translate(640, 470);
    ctx.rotate((8 * Math.PI) / 180);
    ctx.drawImage(image, -240, -65, 480, 129);
    ctx.restore();
    const stream = (
      canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }
    ).captureStream?.(10);
    if (!stream) throw new Error("captureStream unavailable");
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: async () => stream },
    });
    delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
  }, token);
}

test.describe("web card scanner", () => {
  test("desktop layout fits all scanner cards without page scrolling", async ({
    page,
  }) => {
    await openScanner(page);
    await expect(page.getByRole("heading", { name: "دوربین" })).toBeInViewport();
    await expect(
      page.getByRole("heading", { name: "ورود دستی کد کارت" }),
    ).toBeInViewport();
    await expect(
      page.getByRole("button", { name: "بررسی کارت" }),
    ).toBeInViewport();
    await expect(
      page.getByText("هنوز کارتی اسکن نشده است"),
    ).toBeInViewport();
    const videoBox = await page
      .getByLabel("پیش‌نمایش دوربین اسکنر کارت")
      .boundingBox();
    const cameraButtonBox = await page
      .getByRole("button", { name: "روشن کردن دوربین" })
      .boundingBox();
    expect(videoBox).not.toBeNull();
    expect(cameraButtonBox).not.toBeNull();
    expect(
      Math.abs(
        cameraButtonBox!.y +
          cameraButtonBox!.height / 2 -
          (videoBox!.y + videoBox!.height / 2),
      ),
    ).toBeLessThan(8);
    expect(
      Math.abs(
        cameraButtonBox!.x +
          cameraButtonBox!.width / 2 -
          (videoBox!.x + videoBox!.width / 2),
      ),
    ).toBeLessThan(8);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("manual entry resolves raw token and /pass/ link without changing attendance", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await openScanner(page);

    const input = page.locator("#scan-manual-token");
    await input.fill(seed.members.a.token);
    await page.getByRole("button", { name: "بررسی کارت" }).click();
    await expect(
      page.getByRole("heading", {
        name: `${seed.members.a.firstName} ${seed.members.a.lastName}`,
      }),
    ).toBeVisible();
    await expect(page.getByText("ثبت ورود").first()).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "کارت شناسایی شد" }),
    ).toBeVisible();

    const videoBox = await page
      .getByLabel("پیش‌نمایش دوربین اسکنر کارت")
      .boundingBox();
    const manualInputBox = await input.boundingBox();
    expect(videoBox).not.toBeNull();
    expect(manualInputBox).not.toBeNull();
    expect(manualInputBox!.y).toBeGreaterThan(videoBox!.y + videoBox!.height);

    await input.fill(`https://camp.test/pass/${seed.members.b.token}`);
    await page.getByRole("button", { name: "بررسی کارت" }).click();
    await expect(
      page.getByRole("heading", {
        name: `${seed.members.b.firstName} ${seed.members.b.lastName}`,
      }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "ثبت خروج" })).toBeVisible();

    await input.fill("not-a-card!");
    await page.getByRole("button", { name: "بررسی کارت" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "بارکد مشکل دارد" }),
    ).toBeVisible();
    await expect(
      page.getByText("کارت خوانده نشد یا نامعتبر است.").first(),
    ).toBeVisible();
    // The 400 above is logged by Chrome itself as a failed resource; every
    // other browser error would still fail here.
    expect(errors.filter((text) => !/Failed to load resource.*400/.test(text))).toEqual(
      [],
    );
  });

  test("camera scanning resolves a QR link and records the admin punch", async ({
    page,
  }) => {
    await stubBarcodeCamera(page, `https://camp.test/pass/${seed.members.b.token}`);

    const errors = watchPageErrors(page);
    await openScanner(page);

    await page.getByRole("button", { name: "روشن کردن دوربین" }).click();
    await expect(page.getByText("دوربین فعال است")).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: `${seed.members.b.firstName} ${seed.members.b.lastName}`,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "بارکد کارت اسکن شد" }),
    ).toBeVisible();
    await expect(
      page.getByText(
        `${seed.members.b.firstName} ${seed.members.b.lastName} شناسایی شد.`,
      ),
    ).toBeVisible();

    await page.evaluate(() => {
      (window as unknown as { __scanToken?: string | null }).__scanToken = null;
    });

    const punchButton = page.getByRole("button", { name: "ثبت خروج" });
    await expect(punchButton).toBeVisible();
    await punchButton.click();
    await expect(
      page.getByText(/ثبت شد|قبلاً ثبت شده بود/).first(),
    ).toBeVisible();
    // exit1 is done; the model then asks for the second entry.
    await expect(
      page.getByText("مرحلهٔ بعدی این عضو: ورود"),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "ثبت ورود" }).first()).toBeVisible();

    await page.getByRole("button", { name: "کارت بعدی" }).click();
    await expect(page.getByText("هنوز کارتی اسکن نشده است")).toBeVisible();
    await expect(
      page.getByText(`${seed.members.b.firstName} ${seed.members.b.lastName} —`)
        .first(),
    ).toBeVisible();

    await page.getByRole("button", { name: "خاموش کردن دوربین" }).click();
    await expect(page.getByRole("button", { name: "روشن کردن دوربین" })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("camera scanning a tilted Code128 barcode works without BarcodeDetector", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await page.addInitScript({
      path: "node_modules/jsbarcode/dist/JsBarcode.all.min.js",
    });
    await openScanner(page);
    await stubLinearBarcodeCamera(page, seed.members.a.token);

    await page.getByRole("button", { name: "روشن کردن دوربین" }).click();
    await expect(
      page.getByRole("heading", {
        name: `${seed.members.a.firstName} ${seed.members.a.lastName}`,
      }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByRole("status").filter({ hasText: "بارکد کارت اسکن شد" }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("mobile scan opens the attendance result as a popup", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubBarcodeCamera(page, `https://camp.test/pass/${seed.members.b.token}`);
    const errors = watchPageErrors(page);
    await openScanner(page);

    await page.getByRole("button", { name: "روشن کردن دوربین" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("heading", {
        name: `${seed.members.b.firstName} ${seed.members.b.lastName}`,
      }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: /^ثبت (ورود|خروج)$/ }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "کارت بعدی" }),
    ).toBeVisible();

    await page.evaluate(() => {
      (window as unknown as { __scanToken?: string | null }).__scanToken = null;
    });
    await dialog.getByRole("button", { name: "کارت بعدی" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("هنوز کارتی اسکن نشده است")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("camera scanning an invalid barcode shows an error toast", async ({
    page,
  }) => {
    await stubBarcodeCamera(page, "not-a-card!");
    const errors = watchPageErrors(page);
    await openScanner(page);

    await page.getByRole("button", { name: "روشن کردن دوربین" }).click();
    await expect(page.getByText("دوربین فعال است")).toBeVisible();
    const alert = page.getByRole("alert").filter({ hasText: "بارکد مشکل دارد" });
    await expect(alert).toBeVisible();
    await expect(
      page.getByText("کارت خوانده نشد یا نامعتبر است.").first(),
    ).toBeVisible();
    // The feedback floats directly below the camera card instead of pushing
    // the layout or appearing again in the corner as a separate toast.
    const feedback = page.locator("[data-scanner-feedback]");
    await expect(feedback).toHaveCount(1);
    expect(
      await feedback.evaluate((element) => getComputedStyle(element).position),
    ).toBe("absolute");
    const feedbackBox = await feedback.boundingBox();
    const videoBox = await page
      .getByLabel("پیش‌نمایش دوربین اسکنر کارت")
      .boundingBox();
    expect(feedbackBox).not.toBeNull();
    expect(videoBox).not.toBeNull();
    expect(feedbackBox!.y).toBeGreaterThanOrEqual(videoBox!.y + videoBox!.height);
    expect(await page.getByRole("alert").count()).toBe(1);
    expect(
      errors.filter((text) => !/Failed to load resource.*400/.test(text)),
    ).toEqual([]);
  });

  test("scanning a pending self-punch offers approve-and-register", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await openScanner(page);

    // Member D self-punched entry today; it is pending approval. The scanner
    // is definitive, so it must offer to approve that same punch instead of
    // dead-ending on "در انتظار تأیید مدیر".
    await page.locator("#scan-manual-token").fill(seed.members.d.token);
    await page.getByRole("button", { name: "بررسی کارت" }).click();
    await expect(
      page.getByRole("heading", {
        name: `${seed.members.d.firstName} ${seed.members.d.lastName}`,
      }),
    ).toBeVisible();
    const approveButton = page.getByRole("button", {
      name: "تأیید و ثبت ورود",
    });
    await expect(approveButton).toBeVisible();
    await approveButton.click();
    await expect(page.getByText(/ثبت و تایید شد/).first()).toBeVisible();
    // Entry is approved now; the next step offered is the exit.
    await expect(
      page.getByRole("button", { name: "ثبت خروج" }).first(),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("camera permission denial falls back to manual entry", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: async () => {
            throw new DOMException("Permission denied", "NotAllowedError");
          },
        },
      });
    });
    await openScanner(page);
    await page.getByRole("button", { name: "روشن کردن دوربین" }).click();
    await expect(
      page.getByText(/دسترسی دوربین داده نشد/).first(),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "تلاش مجدد دوربین" })).toBeVisible();
    await page.locator("#scan-manual-token").fill(seed.members.a.token);
    await page.getByRole("button", { name: "بررسی کارت" }).click();
    await expect(
      page.getByRole("heading", {
        name: `${seed.members.a.firstName} ${seed.members.a.lastName}`,
      }),
    ).toBeVisible();
  });

  test("camera is allowed only on the scanner page", async ({ page }) => {
    await loginAdmin(page);
    const scanResponse = await page.request.get("/admin/scan");
    expect(scanResponse.headers()["permissions-policy"]).toContain(
      "camera=(self)",
    );
    expect(scanResponse.headers()["permissions-policy"]).toContain(
      "microphone=()",
    );
    const adminResponse = await page.request.get("/admin");
    expect(adminResponse.headers()["permissions-policy"]).toContain("camera=()");
  });
});
