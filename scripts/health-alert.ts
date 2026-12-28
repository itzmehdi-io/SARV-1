/**
 * Disk / uptime / backup / TLS watchdog for a self-hosted camp-attendance box.
 *
 *   node scripts/health-alert.ts
 *   sarv alert
 *
 * Runs from cron every five minutes (`sarv setup` installs the line) and can be
 * invoked by hand. It checks:
 *   - `GET /api/health` on the loopback port (process + SQLite reachable)
 *   - the free space on the repository filesystem (warn/critical thresholds)
 *   - the age of the newest database snapshot in `backups/`
 *   - optionally the systemd unit, when running on Linux with systemd
 *   - optionally a TLS certificate (`ALERT_TLS_HOST`), warning under 14 days
 *
 * Notifications go to Telegram when `ALERT_TELEGRAM_BOT_TOKEN` and
 * `ALERT_TELEGRAM_CHAT_ID` are set, and/or to a JSON webhook when
 * `ALERT_WEBHOOK_URL` is set. With neither configured the findings are only
 * printed (still useful in `sarv logs` / cron mail). State in
 * `ALERT_STATE_FILE` (default `data/alert-state.json`) keeps repeated runs
 * from spamming: a new or worsened problem is sent immediately, reminders are
 * repeated every `ALERT_REMINDER_HOURS` (default 6), and a recovery message is
 * sent once when it clears.
 *
 * This process cannot tell anyone when the whole server is off; pair it with an
 * external uptime monitor pointed at `/api/health` (see docs/audit notes).
 */
import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, rename, stat, statfs, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { connect as tlsConnect, type PeerCertificate } from "node:tls";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

type Level = "warning" | "critical";

type Finding = {
  key: string;
  level: Level;
  summary: string;
  detail: string;
};

type ActiveEntry = {
  since: string;
  lastSentAt: string;
  level: Level;
  summary: string;
};

type AlertState = {
  active: Record<string, ActiveEntry>;
};

const execFileAsync = promisify(execFile);

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function envFlag(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  return !["0", "false", "off", "no"].includes(raw);
}

function formatGiB(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(bytes < 10 * 1024 ** 3 ? 2 : 1)} گیگابایت`;
}

function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours > 0) return `${hours} ساعت و ${rest} دقیقه`;
  return `${rest} دقیقه`;
}

async function checkHealth(findings: Finding[]): Promise<void> {
  const port = process.env.PORT?.trim() || "3000";
  const url =
    process.env.ALERT_HEALTH_URL?.trim() ||
    `http://127.0.0.1:${port}/api/health`;
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: { Accept: "application/json" },
    });
    let payload: { ok?: boolean } | null = null;
    try {
      payload = (await response.json()) as { ok?: boolean };
    } catch {
      payload = null;
    }
    if (response.status !== 200 || !payload?.ok) {
      findings.push({
        key: "health",
        level: "critical",
        summary: "سرویس به درخواست سلامت پاسخ درست نداد",
        detail: `پاسخ ${url}: کد HTTP ${response.status}`,
      });
    }
  } catch (error) {
    findings.push({
      key: "health",
      level: "critical",
      summary: "سرویس روی سرور پاسخ نمی‌دهد",
      detail: `${url} در دسترس نیست (${error instanceof Error ? error.message : String(error)})`,
    });
  }
}

async function checkDisk(findings: Finding[]): Promise<void> {
  const target = resolve(
    process.env.ALERT_DISK_PATH?.trim() || process.cwd(),
  );
  const warnPct = envNumber("ALERT_DISK_WARN_PCT", 85);
  const criticalPct = envNumber("ALERT_DISK_CRIT_PCT", 92);
  const minFreeMb = envNumber("ALERT_MIN_FREE_MB", 1024);
  try {
    const info = await statfs(target);
    const total = Number(info.blocks) * Number(info.bsize);
    const free = Number(info.bavail) * Number(info.bsize);
    if (total <= 0) return;
    const usedPct = ((total - free) / total) * 100;
    const status = `${usedPct.toFixed(1)}٪ استفاده‌شده — ${formatGiB(free)} آزاد از ${formatGiB(total)}`;
    if (usedPct >= criticalPct || (minFreeMb > 0 && free < minFreeMb * 1024 ** 2)) {
      findings.push({
        key: "disk",
        level: "critical",
        summary: "فضای دیسک بحرانی است",
        detail: `${target}: ${status}`,
      });
    } else if (usedPct >= warnPct) {
      findings.push({
        key: "disk",
        level: "warning",
        summary: "فضای دیسک کم است",
        detail: `${target}: ${status}`,
      });
    }
  } catch (error) {
    findings.push({
      key: "disk",
      level: "warning",
      summary: "وضعیت فضای دیسک خوانده نشد",
      detail: `${target}: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
}

async function checkBackup(findings: Finding[]): Promise<void> {
  if (!envFlag("ALERT_CHECK_BACKUP", true)) return;
  const dir = resolve(
    process.env.ALERT_BACKUP_DIR?.trim() || "backups",
  );
  const maxHours = envNumber("ALERT_BACKUP_MAX_HOURS", 26);
  try {
    const names = (await readdir(dir)).filter((name) =>
      /^camp-attendance-.*\.db$/.test(name),
    );
    if (names.length === 0) {
      findings.push({
        key: "backup",
        level: "warning",
        summary: "هیچ نسخه پشتیبانی پیدا نشد",
        detail: `در ${dir} فایل پشتیبان camp-attendance-*.db وجود ندارد`,
      });
      return;
    }
    let newest = { name: names[0], mtimeMs: 0 };
    for (const name of names) {
      const info = await stat(resolve(dir, name));
      if (info.mtimeMs > newest.mtimeMs) {
        newest = { name, mtimeMs: info.mtimeMs };
      }
    }
    const ageMs = Date.now() - newest.mtimeMs;
    if (ageMs > maxHours * 3_600_000) {
      findings.push({
        key: "backup",
        level: "warning",
        summary: "آخرین نسخه پشتیبان قدیمی است",
        detail: `${newest.name} از ${formatDuration(ageMs)} پیش ساخته شده (حد ${maxHours} ساعت)`,
      });
    }
  } catch (error) {
    findings.push({
      key: "backup",
      level: "warning",
      summary: "پوشه پشتیبان در دسترس نیست",
      detail: `${dir}: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
}

async function checkService(findings: Finding[]): Promise<void> {
  if (
    process.platform !== "linux" ||
    !envFlag("ALERT_CHECK_SERVICE", true)
  ) {
    return;
  }
  const unit = process.env.ALERT_SERVICE_UNIT?.trim() || "camp-attendance.service";
  try {
    const { stdout } = await execFileAsync("systemctl", ["is-active", unit]);
    if (stdout.trim() !== "active") {
      findings.push({
        key: "service",
        level: "critical",
        summary: "سرویس systemd فعال نیست",
        detail: `systemctl is-active ${unit}: ${stdout.trim() || "unknown"}`,
      });
    }
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stdout?: string };
    if (err.code === "ENOENT") return; // no systemd on this host
    const output = (err.stdout || err.message || "").trim();
    findings.push({
      key: "service",
      level: "critical",
      summary: "سرویس systemd فعال نیست",
      detail: `systemctl is-active ${unit}: ${output || "inactive"}`,
    });
  }
}

function readPeerCertificate(
  host: string,
  port: number,
  timeoutMs: number,
): Promise<PeerCertificate> {
  return new Promise((resolvePromise, reject) => {
    const socket = tlsConnect(
      { host, port, servername: host, rejectUnauthorized: false },
      () => {
        const cert = socket.getPeerCertificate();
        socket.end();
        if (!cert || !cert.valid_to) {
          reject(new Error("certificate not presented"));
          return;
        }
        resolvePromise(cert);
      },
    );
    socket.setTimeout(timeoutMs, () => {
      socket.destroy(new Error("TLS check timed out"));
    });
    socket.on("error", reject);
  });
}

async function checkTls(findings: Finding[]): Promise<void> {
  const host = process.env.ALERT_TLS_HOST?.trim();
  if (!host) return;
  const port = envNumber("ALERT_TLS_PORT", 443);
  const minDays = envNumber("ALERT_TLS_MIN_DAYS", 14);
  try {
    const cert = await readPeerCertificate(host, port, 10_000);
    const expires = new Date(cert.valid_to).getTime();
    const daysLeft = (expires - Date.now()) / 86_400_000;
    if (daysLeft <= 0) {
      findings.push({
        key: "tls",
        level: "critical",
        summary: "گواهی TLS منقضی شده است",
        detail: `${host}: گواهی در ${new Date(expires).toISOString()} منقضی شد`,
      });
    } else if (daysLeft < minDays) {
      findings.push({
        key: "tls",
        level: daysLeft < 3 ? "critical" : "warning",
        summary: "گواهی TLS به‌زودی منقضی می‌شود",
        detail: `${host}: ${Math.floor(daysLeft)} روز باقی مانده — sarv cert`,
      });
    }
  } catch (error) {
    findings.push({
      key: "tls",
      level: "warning",
      summary: "بررسی گواهی TLS ممکن نشد",
      detail: `${host}:${port}: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
}

/** Sends one text message to every configured channel. Returns delivery success. */
async function deliver(text: string): Promise<boolean> {
  const results: boolean[] = [];
  const token = process.env.ALERT_TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.ALERT_TELEGRAM_CHAT_ID?.trim();
  if (token && chatId) {
    try {
      const response = await fetch(
        `https://api.telegram.org/bot${token}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text,
            disable_web_page_preview: true,
          }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!response.ok) {
        console.error(`alert telegram failed: HTTP ${response.status}`);
        results.push(false);
      } else {
        results.push(true);
      }
    } catch (error) {
      console.error("alert telegram failed:", error);
      results.push(false);
    }
  }
  const webhook = process.env.ALERT_WEBHOOK_URL?.trim();
  if (webhook) {
    try {
      const response = await fetch(webhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, source: "camp-attendance" }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        console.error(`alert webhook failed: HTTP ${response.status}`);
        results.push(false);
      } else {
        results.push(true);
      }
    } catch (error) {
      console.error("alert webhook failed:", error);
      results.push(false);
    }
  }
  if (results.length === 0) {
    // No channel configured: the log is the notification.
    console.log(text);
    return true;
  }
  return results.every(Boolean);
}

function formatAlert(
  title: string,
  findings: Finding[],
  extra?: string,
): string {
  const stamp = new Intl.DateTimeFormat("fa-IR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Tehran",
  }).format(new Date());
  const lines = [title, ...findings.map((f) => `• ${f.summary}\n  ${f.detail}`)];
  if (extra) lines.push(extra);
  lines.push(`زمان: ${stamp}`);
  return lines.join("\n");
}

async function loadState(path: string): Promise<AlertState> {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as AlertState;
    if (parsed && typeof parsed === "object" && parsed.active && typeof parsed.active === "object") {
      return parsed;
    }
  } catch {
    // First run or a corrupt file: start fresh rather than crash the cron job.
  }
  return { active: {} };
}

async function saveState(path: string, state: AlertState): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
  await rename(tmp, path);
}

export async function runAlertCheck(): Promise<Finding[]> {
  const findings: Finding[] = [];
  await Promise.all([
    checkHealth(findings),
    checkDisk(findings),
    checkBackup(findings),
    checkService(findings),
    checkTls(findings),
  ]);

  const statePath = resolve(
    process.env.ALERT_STATE_FILE?.trim() || "data/alert-state.json",
  );
  const reminderMs =
    envNumber("ALERT_REMINDER_HOURS", 6) * 3_600_000;
  const state = await loadState(statePath);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const current = new Map(findings.map((finding) => [finding.key, finding]));
  let changed = false;

  for (const finding of findings) {
    const previous = state.active[finding.key];
    if (!previous) {
      const delivered = await deliver(
        formatAlert(
          `⚠️ هشدار جدید کمپ (${finding.level === "critical" ? "بحرانی" : "اخطار"})`,
          [finding],
        ),
      );
      state.active[finding.key] = {
        since: nowIso,
        lastSentAt: delivered ? nowIso : new Date(0).toISOString(),
        level: finding.level,
        summary: finding.summary,
      };
      changed = true;
      continue;
    }
    const escalated = previous.level !== finding.level;
    const due =
      previous.level === "warning" &&
      finding.level === "warning" &&
      now - Date.parse(previous.lastSentAt) >= reminderMs;
    const becameWarning =
      previous.level === "critical" &&
      finding.level === "warning" &&
      now - Date.parse(previous.lastSentAt) >= reminderMs;
    if (escalated || due || becameWarning) {
      const title = escalated
        ? finding.level === "critical"
          ? "🔴 وضعیت هشدار بحرانی شد"
          : "🟡 سطح هشدار کاهش یافت"
        : "⏰ یادآوری هشدار کمپ";
      const delivered = await deliver(formatAlert(title, [finding]));
      previous.level = finding.level;
      previous.summary = finding.summary;
      previous.lastSentAt = delivered ? nowIso : new Date(0).toISOString();
      changed = true;
    }
  }

  for (const key of Object.keys(state.active)) {
    if (current.has(key)) continue;
    const previous = state.active[key];
    await deliver(
      formatAlert("✅ مشکل برطرف شد", [
        {
          key,
          level: previous.level,
          summary: previous.summary,
          detail: `مدت بروز مشکل: ${formatDuration(now - Date.parse(previous.since))}`,
        },
      ]),
    );
    delete state.active[key];
    changed = true;
  }

  if (changed) {
    try {
      await saveState(statePath, state);
    } catch (error) {
      console.error("alert state could not be saved:", error);
    }
  }

  const activeKeys = new Set(Object.keys(state.active));
  if (findings.length === 0) {
    console.log("health-alert: all clear");
  } else {
    for (const finding of findings) {
      console.log(
        `health-alert: [${finding.level}] ${finding.key}: ${finding.summary} — ${finding.detail}`,
      );
    }
  }
  if (activeKeys.size > 0) process.exitCode = 0;
  return findings;
}

// Only run when executed directly, so tests can import the helpers.
const invokedDirectly =
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  runAlertCheck().catch((error) => {
    console.error("health-alert failed:", error);
    process.exitCode = 1;
  });
}
