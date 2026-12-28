import { expect, test } from "@playwright/test";
import { loginAdmin } from "./helpers";

test.describe("PWA app shell", () => {
  test("manifest, offline page and service worker are served with correct headers", async ({
    request,
  }) => {
    const manifestResponse = await request.get("/manifest.webmanifest");
    expect(manifestResponse.status()).toBe(200);
    expect(manifestResponse.headers()["content-type"]).toBe(
      "application/manifest+json",
    );
    const manifest = await manifestResponse.json();
    expect(manifest).toMatchObject({
      name: expect.stringContaining("سرو"),
      short_name: "سرو",
      start_url: "/",
      scope: "/",
      display: "standalone",
      lang: "fa",
      dir: "rtl",
    });
    const iconSizes = manifest.icons.map(
      (icon: { sizes: string; purpose?: string }) =>
        `${icon.sizes}:${icon.purpose ?? "any"}`,
    );
    expect(iconSizes).toEqual(
      expect.arrayContaining([
        "192x192:any",
        "512x512:any",
        "512x512:maskable",
      ]),
    );

    const swResponse = await request.get("/sw.js");
    expect(swResponse.status()).toBe(200);
    expect(swResponse.headers()["content-type"]).toContain("text/javascript");
    expect(swResponse.headers()["cache-control"]).toBe("no-cache");

    const offlineResponse = await request.get("/offline.html");
    expect(offlineResponse.status()).toBe(200);
    expect(offlineResponse.headers()["content-type"]).toContain("text/html");

    for (const icon of [
      "/icons/icon-192.png",
      "/icons/icon-512.png",
      "/icons/icon-maskable-512.png",
      "/icons/apple-touch-icon.png",
    ]) {
      const response = await request.get(icon);
      expect(response.status(), icon).toBe(200);
      expect(response.headers()["content-type"], icon).toBe("image/png");
    }
  });

  test("document links the manifest and install metadata", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      "href",
      "/manifest.webmanifest",
    );
    await expect(
      page.locator('link[rel="apple-touch-icon"]'),
    ).toHaveAttribute("href", "/icons/apple-touch-icon.png");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      "#0b2d5b",
    );
  });

  test("service worker precaches only the shell and falls back offline for private pages", async ({
    page,
    context,
  }) => {
    await loginAdmin(page);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      for (let attempt = 0; attempt < 100; attempt++) {
        if (navigator.serviceWorker.controller) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error("service worker did not take control");
    });

    const cachedPaths = await page.evaluate(async () => {
      const paths: string[] = [];
      for (const name of await caches.keys()) {
        if (!name.startsWith("sarv-")) continue;
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          paths.push(new URL(request.url).pathname);
        }
      }
      return paths;
    });
    expect(cachedPaths).toContain("/offline.html");
    for (const forbidden of [
      "/api",
      "/admin",
      "/me",
      "/pass",
      "/apply",
      "/log",
      "/login",
    ]) {
      expect(
        cachedPaths.filter(
          (path) => path === forbidden || path.startsWith(`${forbidden}/`),
        ),
        `${forbidden} must not be cached`,
      ).toEqual([]);
    }
    expect(cachedPaths.filter((path) => path.endsWith(".data"))).toEqual([]);

    await context.setOffline(true);
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", { name: "اتصال اینترنت برقرار نیست" }),
    ).toBeVisible();
    const apiReachedWhileOffline = await page.evaluate(() =>
      fetch("/api/health")
        .then(() => true)
        .catch(() => false),
    );
    expect(apiReachedWhileOffline).toBe(false);
    await context.setOffline(false);
  });
});
