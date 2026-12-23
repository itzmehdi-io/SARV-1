#!/usr/bin/env node
/**
 * sarv — the operator's menu for this server, in the terminal.
 *
 *   sarv                 interactive menu (needs a TTY)
 *   sarv status          same entries, one shot, for scripts
 *   sarv help            list them
 *
 * Everything here shells out to the `camp` CLI or to a fixed argv, so the
 * menu is a front end rather than a second implementation of the same
 * operations. Nothing in the client path reaches a shell.
 */
import { spawn, execFile } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
// Installed as /usr/local/bin/sarv, so the relative guess is /usr/local —
// fall back to the deployment directory unless we are running in-tree.
const guess = resolve(HERE, "..");
const REPO =
  process.env.CAMP_REPO_DIR ??
  (existsSync(join(guess, "deploy", "camp")) ? guess : "/srv/camp-attendance");
const UNIT = "camp-attendance.service";
const CAMP = join(REPO, "deploy", "camp");
const DB = process.env.DATABASE_PATH ?? join(REPO, "data", "camp-attendance.db");

const C = {
  reset: "\x1b[0m", bold: "\x1b[1m", dim: "\x1b[2m",
  red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m",
  blue: "\x1b[34m", cyan: "\x1b[36m", grey: "\x1b[90m",
  sel: "\x1b[7m",
};

const sh = (cmd, args, opts = {}) =>
  new Promise((res) =>
    execFile(cmd, args, { timeout: 8000, maxBuffer: 4 << 20, ...opts }, (e, so) =>
      res(e ? "" : String(so).trim()),
    ),
  );

// --------------------------------------------------------------------- menu
const SECTIONS = [
  {
    title: "عملیات",
    items: [
      { id: "status", label: "وضعیت سیستم", hint: "سرویس · دیسک · حافظه · گواهی · گیت", run: () => run([CAMP, ["status"]], { raw: true }) },
      { id: "doctor", label: "بررسی و تعمیر", hint: "تشخیص ایرادها و رفعشان", children: "repair" },
      { id: "update", label: "به‌روزرسانی کامل", hint: "git pull → npm ci → build → restart", danger: true, run: () => run(["npm", ["run", "build"]], {}) },
    ],
  },
  {
    title: "نصب",
    items: [
      { id: "deps", label: "پکیج‌های سیستم", hint: "nginx · certbot · git · build tools", run: () => run(["apt-get", ["install", "-y", "--no-install-recommends", "git", "curl", "ca-certificates", "nginx", "certbot", "python3-certbot-nginx", "python3", "make", "g++", "pkg-config"]], {}) },
      { id: "npm", label: "وابستگی‌های نود", hint: "npm ci", run: () => run(["npm", ["ci", "--silent"]], { cwd: REPO }) },
      { id: "migrate", label: "اجرای مهاجرت‌ها", hint: "drizzle → sqlite", run: () => run(["node", ["scripts/migrate.ts"]], { cwd: REPO, env: { ...process.env, DATABASE_PATH: DB } }) },
    ],
  },
  {
    title: "پایگاه داده",
    items: [
      { id: "integrity", label: "بررسی یکپارچگی", hint: "PRAGMA integrity_check", run: integrity },
      { id: "vacuum", label: "جداکردن فضای آزاد", hint: "VACUUM", danger: true, run: () => run(["node", ["-e", `const D=require("better-sqlite3");const db=new D(process.env.DATABASE_PATH);db.pragma("wal_checkpoint(TRUNCATE)");db.exec("VACUUM");console.log("ok",require("fs").statSync(process.env.DATABASE_PATH).size,"bytes");db.close()`]], { cwd: REPO, env: { ...process.env, DATABASE_PATH: DB } }) },
      { id: "backup", label: "پشتیبان‌گیری", hint: "snapshot + کلید رمزنگاری", run: () => run(["node", ["scripts/backup-db.ts"]], { cwd: REPO, env: { ...process.env, DATABASE_PATH: DB } }) },
      { id: "backups", label: "فهرست بکاپ‌ها", hint: "آخرین نسخه‌ها", run: listBackups },
    ],
  },
  {
    title: "سرویس",
    items: [
      { id: "restart", label: "راه‌اندازی مجدد", hint: "systemctl restart", run: () => run(["systemctl", ["restart", UNIT]], {}) },
      { id: "stop", label: "توقف", hint: "systemctl stop", danger: true, run: () => run(["systemctl", ["stop", UNIT]], {}) },
      { id: "logs", label: "لاگ زنده", hint: "journalctl -f", run: liveLogs },
      { id: "cert", label: "تمدید گواهی", hint: "certbot renew", run: () => run([CAMP, ["cert"]], { raw: true }) },
    ],
  },
];

// "بررسی و تعمیر" submenu — the things that actually go wrong.
const REPAIR = [
  { id: "r-doctor", label: "تشخیص (doctor)", hint: "همهٔ بررسی‌ها", run: () => run([CAMP, ["doctor"]], { raw: true }) },
  { id: "r-restart", label: "راه‌اندازی مجدد سرویس", hint: "رفع گیر کردن", run: () => run(["systemctl", ["restart", UNIT]], {}) },
  { id: "r-perms", label: "اصلاح مالکیت data/", hint: "کاربر سرویس", run: () => run(["chown", ["-R", "camp-attendance:camp-attendance", join(REPO, "data")]], {}) },
  { id: "r-migrate", label: "اجرای دوبارهٔ مهاجرت‌ها", hint: "اگر ستونی جا مانده", run: () => run(["node", ["scripts/migrate.ts"]], { cwd: REPO, env: { ...process.env, DATABASE_PATH: DB } }) },
  { id: "r-rebuild", label: "پاک‌سازی و بازسازی build", hint: "وقتی خروجی عجیبه", danger: true, run: rebuild },
  { id: "r-disk", label: "پاک‌سازی دیسک", hint: "apt cache · journal · بکاپ‌های قدیمی", run: cleanDisk },
];

// ------------------------------------------------------------------ actions
async function integrity() {
  const out = await sh("node", ["-e",
    `const D=require("better-sqlite3");const db=new D(process.env.DATABASE_PATH,{readonly:true});
     console.log("integrity:", db.pragma("integrity_check")[0].integrity_check);
     console.log("foreign_keys:", db.pragma("foreign_keys")[0].foreign_keys);
     for (const t of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all())
       console.log("  ", t.name, db.prepare("SELECT COUNT(*) c FROM "+t.name).get().c);
     db.close()`],
    { cwd: REPO, env: { ...process.env, DATABASE_PATH: DB } });
  print(out || "دسترسی به دیتابیس ممکن نشد");
}

async function listBackups() {
  const dir = join(REPO, "backups");
  if (!existsSync(dir)) return print("پوشهٔ بکاپ وجود ندارد");
  const files = readdirSync(dir).filter((f) => f.endsWith(".db")).sort().reverse().slice(0, 10);
  if (!files.length) return print("هنوز بکاپی گرفته نشده");
  print(files.map((f) => {
    const st = statSync(join(dir, f));
    const key = existsSync(join(dir, f + ".key")) ? " +کلید" : " بدون کلید";
    return `  ${(st.size / 1024).toFixed(0).padStart(6)} KB  ${f.replace("camp-attendance-", "").replace(".db", "")}${C.grey}${key}${C.reset}`;
  }).join("\n"));
}

async function rebuild() {
  await run(["rm", ["-rf", join(REPO, "build")]], {});
  await run(["npm", ["run", "build"]], { cwd: REPO });
}

async function cleanDisk() {
  for (const [c, a] of [
    ["apt-get", ["clean"]],
    ["journalctl", ["--vacuum-time=3d"]],
    ["find", [join(REPO, "backups"), "-name", "*.db", "-mtime", "+14", "-delete"]],
  ]) await run([c, a], {});
  const df = await sh("df", ["-h", "/"]);
  print(df.split("\n").slice(-1)[0]);
}

async function liveLogs() {
  print(`${C.dim}خروج با Ctrl+C${C.reset}\n`);
  await new Promise((res) => {
    const p = spawn("journalctl", ["-u", UNIT, "-n", "40", "-f"], { stdio: "inherit" });
    p.on("exit", res);
    const stop = () => { p.kill("SIGINT"); res(); };
    process.once("SIGINT", stop);
  });
}

function run([cmd, args], opts = {}) {
  return new Promise((done) => {
    const p = spawn(cmd, args, {
      cwd: opts.cwd ?? REPO,
      env: opts.env ?? process.env,
      stdio: opts.raw ? "inherit" : ["ignore", "pipe", "pipe"],
    });
    if (opts.raw) {
      p.on("exit", (code) => done(code === 0));
      return;
    }
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("exit", (code) => {
      print((out.trim() || "(بدون خروجی)") + (code === 0 ? "" : `\n${C.red}exit ${code}${C.reset}`));
      done(code === 0);
    });
  });
}

// ------------------------------------------------------------------ display
const print = (s) => process.stdout.write(String(s) + "\n");
// `sarv help | head -3` closes stdout under us; that is a normal way to use a
// CLI, not a failure worth a stack trace.
process.stdout.on("error", (e) => { if (e.code === "EPIPE") process.exit(0); });
process.stderr.on("error", (e) => { if (e.code === "EPIPE") process.exit(0); });
let menuStack = [];
let cursor = 0;

function draw(title, items, foot) {
  const rows = [];
  rows.push(`\x1b[2J\x1b[H${C.cyan}${C.bold}  سرو${C.reset} ${C.grey}· ${title}${C.reset}`);
  rows.push(C.grey + "  " + "─".repeat(56) + C.reset);
  items.forEach((it, i) => {
    const on = i === cursor;
    const arrow = on ? `${C.cyan}▸${C.reset}` : " ";
    const label = on ? `${C.sel}${it.label}${C.reset}` : it.label;
    const hint = it.hint ? `${C.grey}  ${it.hint}${C.reset}` : "";
    const bang = it.danger ? ` ${C.red}!${C.reset}` : "";
    rows.push(`  ${arrow} ${label}${bang}${hint}`);
  });
  rows.push(C.grey + "  " + "─".repeat(56) + C.reset);
  rows.push(`  ${C.grey}${foot}${C.reset}`);
  process.stdout.write(rows.join("\n") + "\n");
}

async function menu(title, items, foot = "↑↓ حرکت · Enter انتخاب · q خروج") {
  cursor = 0;
  menuStack.push({ title, items, foot });
  await loop();
}

async function loop() {
  for (;;) {
    const { title, items, foot } = menuStack[menuStack.length - 1];
    draw(title, items, foot);
    const key = await readKey();
    if (key === "up" || key === "k") cursor = (cursor - 1 + items.length) % items.length;
    else if (key === "down" || key === "j") cursor = (cursor + 1) % items.length;
    else if (/^[1-9]$/.test(key)) {
      const n = Number(key) - 1;
      if (n < items.length) { cursor = n; return choose(items[n]); }
    } else if (key === "enter") return choose(items[cursor]);
    else if (key === "esc" || key === "q") {
      if (menuStack.length > 1) { menuStack.pop(); cursor = 0; }
      else { cleanup(); process.exit(0); }
    } else if (key === "backspace") {
      if (menuStack.length > 1) { menuStack.pop(); cursor = 0; }
    }
  }
}

async function choose(item) {
  if (item.quit) { cleanup(); process.exit(0); }
  if (item.children === "repair") {
    cursor = 0;
    return menu("تعمیر", REPAIR, "Esc بازگشت · ↑↓ حرکت · Enter اجرا");
  }
  if (item.section) {
    cursor = 0;
    return menu(item.section.title, item.section.items, "Esc بازگشت · ↑↓ حرکت · Enter اجرا");
  }
  print(`\n${C.cyan}▸ ${item.label}${C.reset} ${C.grey}…${C.reset}\n`);
  try {
    await item.run();
  } catch (e) {
    print(`${C.red}✗ ${e.message}${C.reset}`);
  }
  print(`\n${C.dim}هر کلیدی برای بازگشت به منو${C.reset}`);
  await readKey();
}

// ------------------------------------------------------------------- input
function readKey() {
  return new Promise((res) => {
    const onData = (buf) => {
      const s = buf.toString("utf8");
      process.stdin.off("data", onData);
      process.stdin.pause();
      if (s === "\r" || s === "\n") return res("enter");
      if (s === "\x1b[A") return res("up");
      if (s === "\x1b[B") return res("down");
      if (s === "\x1b" || s === "\x03") return res("esc");
      if (s === "\x7f" || s === "\b") return res("backspace");
      res(/^[0-9a-zA-Z]$/.test(s) ? s : "other");
    };
    process.stdin.on("data", onData);
    process.stdin.resume();
  });
}
function cleanup() {
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  process.stdin.pause();
  process.stdout.write("\x1b[?25h");
}

// ------------------------------------------------------------------- entry
const cmd = process.argv[2];

if (!cmd) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    print("حالت تعاملی به TTY نیاز دارد. زیرفرمان‌ها:");
    print("  " + [...SECTIONS.flatMap((s) => s.items.map((i) => i.id)), "repair"].join(" · "));
    process.exit(1);
  }
  process.stdout.write("\x1b[?25l");
  process.stdin.setRawMode?.(true);
  menu("منوی اصلی", [
    ...SECTIONS.map((s) => ({ id: s.id, label: s.title, hint: `${s.items.length} گزینه`, section: s })),
    { id: "quit", label: "خروج", hint: "q", quit: true },
  ]).catch(() => {});
} else if (cmd === "help" || cmd === "-h" || cmd === "--help") {
  print("sarv — منوی مدیریت سرور\n");
  for (const s of SECTIONS) {
    print(`${C.cyan}${s.title}${C.reset}`);
    for (const i of s.items) print(`  ${i.id.padEnd(10)} ${i.label} ${C.grey}— ${i.hint}${C.reset}`);
    print("");
  }
  print(`  repair       زیرمنوی تعمیر`);
} else {
  const all = [...SECTIONS.flatMap((s) => s.items), ...REPAIR];
  const found = all.find((i) => i.id === cmd);
  if (!found) { print(`ناشناخته: ${cmd} — ` + `sarv help`); process.exit(1); }
  found.run().then(() => process.exit(0));
}
