import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runAlertCheck } from "./health-alert.ts";

/**
 * The watchdog must keep reminding about a critical problem every reminder
 * interval (default 6h), not go silent after the first message.
 */
describe("health alert reminders", () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.restoreAllMocks();
  });

  it("repeats the reminder for a critical finding after the interval", async () => {
    const dir = await mkdtemp(join(tmpdir(), "camp-alert-"));
    const statePath = join(dir, "alert-state.json");
    const sevenHoursAgo = new Date(Date.now() - 7 * 3_600_000).toISOString();
    await writeFile(
      statePath,
      JSON.stringify({
        active: {
          health: {
            since: sevenHoursAgo,
            lastSentAt: sevenHoursAgo,
            level: "critical",
            summary: "سرویس روی سرور پاسخ نمی‌دهد",
          },
        },
      }),
      "utf8",
    );

    process.env.ALERT_STATE_FILE = statePath;
    // Unreachable health endpoint => the same critical finding again.
    process.env.ALERT_HEALTH_URL = "http://127.0.0.1:1/api/health";
    process.env.ALERT_CHECK_BACKUP = "0";
    process.env.ALERT_CHECK_SERVICE = "0";
    process.env.ALERT_DISK_WARN_PCT = "101";
    process.env.ALERT_DISK_CRIT_PCT = "102";
    process.env.ALERT_MIN_FREE_MB = "0";
    delete process.env.ALERT_TLS_HOST;
    delete process.env.ALERT_TELEGRAM_BOT_TOKEN;
    delete process.env.ALERT_TELEGRAM_CHAT_ID;
    delete process.env.ALERT_WEBHOOK_URL;

    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    });

    const findings = await runAlertCheck();
    expect(findings.some((f) => f.key === "health" && f.level === "critical")).toBe(
      true,
    );
    // No notification channel configured, so delivery is the log line.
    expect(logs.some((line) => line.includes("یادآوری هشدار کمپ"))).toBe(true);

    const state = JSON.parse(await readFile(statePath, "utf8")) as {
      active: Record<string, { lastSentAt: string }>;
    };
    expect(Date.parse(state.active.health.lastSentAt)).toBeGreaterThan(
      Date.parse(sevenHoursAgo),
    );

    // An immediate re-run inside the interval must not remind again.
    logs.length = 0;
    await runAlertCheck();
    expect(logs.some((line) => line.includes("یادآوری هشدار کمپ"))).toBe(false);
  });
});
