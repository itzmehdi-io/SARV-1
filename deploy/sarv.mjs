#!/usr/bin/env node
/**
 * sarv — the operator's menu for this server, in the terminal.
 *
 *   sarv                 interactive menu (needs a TTY)
 *   sarv status          same entries, one shot, for scripts
 *   sarv update          pull, build, migrate, restart (see sarv.sh)
 *   sarv domain <name>   move the site to a new domain, data kept
 *   sarv admins          list every admin + roles + active (no passwords)
 *   sarv promote-admin <username>  make that admin primary admin (owner)
 *   sarv uninstall --backup  back the data up to /root, remove everything
 *   sarv uninstall --purge   remove everything, data included
 *   sarv restore <file>  restore a backup archive
 *   sarv help            list everything
 *
 * The menu is a front end, not a second implementation: server operations
 * shell out to the bash engine (deploy/sarv.sh) or to a fixed argv, so the
 * menu and the CLI can never drift apart. Nothing here reaches a shell.
 */
import { spawn, execFile } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
// Installed as /usr/local/bin/sarv, so the relative guess is /usr/local —
// fall back to the deployment directory unless we are running in-tree.
const guess = resolve(HERE, "..");
const REPO =
  process.env.CAMP_REPO_DIR ??
  (existsSync(join(guess, "deploy", "sarv.sh")) ? guess : "/srv/camp-attendance");
const UNIT = "camp-attendance.service";
const SERVICE_USER = "camp-attendance";
const ENGINE = join(REPO, "deploy", "sarv.sh");
const DB = process.env.DATABASE_PATH ?? join(REPO, "data", "camp-attendance.db");

const C = {
  reset: "\x1b[0m", bold: "\x1b[1m", dim: "\x1b[2m",
  red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m",
  cyan: "\x1b[36m", grey: "\x1b[90m", sel: "\x1b[7m",
};

const print = (s) => process.stdout.write(String(s) + "\n");
// `sarv help | head -3` closes stdout under us; that is a normal way to use a
// CLI, not a failure worth a stack trace.
process.stdout.on("error", (e) => { if (e.code === "EPIPE") process.exit(0); });
process.stderr.on("error", (e) => { if (e.code === "EPIPE") process.exit(0); });

const sh = (cmd, args, opts = {}) =>
  new Promise((res) =>
    execFile(cmd, args, { timeout: 8000, maxBuffer: 4 << 20, ...opts }, (e, so) =>
      res(e ? "" : String(so).trim()),
    ),
  );
// The engine defaults to /srv/camp-attendance; tell it where this menu
// actually lives so a non-default install (or running in-tree) still works.
const engine = (args) =>
  run(["bash", [ENGINE, ...args]], { raw: true, env: { ...process.env, CAMP_REPO_DIR: REPO } });

// --------------------------------------------------------------------- menu
// danger items ask for a y/n confirmation first; confirmWord items (the two
// uninstalls) require typing the word, in the menu and on the CLI alike.
const SECTIONS = [
  {
    title: "Operations",
    hint: "status · update · repair",
    items: [
      { id: "status", label: "System status", hint: "service · disk · cert · git", run: () => engine(["status"]) },
      { id: "check-update", label: "Check for updates", hint: "is a newer commit available?", run: () => engine(["update", "--check"]) },
      { id: "update", label: "Update now", hint: "git pull → build → migrate → restart", danger: true, run: () => engine(["update"]) },
      { id: "doctor", label: "Diagnose & repair", hint: "find problems and fix them", children: "repair" },
    ],
  },
  {
    title: "Database",
    hint: "backup · integrity · vacuum",
    items: [
      { id: "backup", label: "Back up database", hint: "snapshot + encryption key", run: () => run(["node", ["scripts/backup-db.ts"]], { cwd: REPO, env: { ...process.env, DATABASE_PATH: DB } }) },
      { id: "backups", label: "List backups", hint: "recent copies", run: listBackups },
      { id: "integrity", label: "Integrity check", hint: "PRAGMA integrity_check", run: integrity },
      { id: "vacuum", label: "Free disk space", hint: "VACUUM", danger: true, run: () => run(["node", ["-e", `const D=require("better-sqlite3");const db=new D(process.env.DATABASE_PATH);db.pragma("wal_checkpoint(TRUNCATE)");db.exec("VACUUM");console.log("ok",require("fs").statSync(process.env.DATABASE_PATH).size,"bytes");db.close()`]], { cwd: REPO, env: { ...process.env, DATABASE_PATH: DB } }) },
    ],
  },
  {
    title: "Service",
    hint: "restart · stop · logs · certificate",
    items: [
      { id: "restart", label: "Restart", hint: "systemctl restart", run: () => run(["systemctl", ["restart", UNIT]], {}) },
      { id: "stop", label: "Stop", hint: "site goes offline", danger: true, run: () => run(["systemctl", ["stop", UNIT]], {}) },
      { id: "logs", label: "Live logs", hint: "journalctl -f", run: liveLogs },
      { id: "cert", label: "Renew certificate", hint: "certbot renew", run: () => engine(["cert"]) },
    ],
  },
  {
    title: "Install & remove",
    hint: "domain · packages · uninstall",
    items: [
      { id: "domain", label: "Change domain", hint: "new domain, data is kept", run: changeDomain },
      { id: "deps", label: "System packages", hint: "nginx · certbot · git · build tools", run: () => run(["apt-get", ["install", "-y", "--no-install-recommends", "git", "curl", "ca-certificates", "nginx", "certbot", "python3-certbot-nginx", "python3", "make", "g++", "pkg-config"]], {}) },
      { id: "npm", label: "Node dependencies", hint: "npm ci", run: () => run(["npm", ["ci", "--silent"]], { cwd: REPO }) },
      { id: "migrate", label: "Run migrations", hint: "backup first, then drizzle → sqlite", run: () => safeMigrate() },
      { id: "restore", label: "Restore from backup", hint: "archive file → database", danger: true, run: restoreBackup },
      {
        id: "uninstall-backup", label: "Uninstall, keep a backup", hint: "backup file in /root, rest removed",
        danger: true, confirmWord: "BACKUP", exitAfter: true,
        confirmText: "The database and vault key are saved to one archive in /root, then the site, code and old backups are deleted. The next install can restore that archive.",
        run: (confirmed) => engine(["uninstall", "--backup", ...(confirmed ? ["--yes"] : [])]),
      },
      {
        id: "purge", label: "Uninstall & delete everything", hint: "database and backups too",
        danger: true, confirmWord: "DELETE", exitAfter: true,
        confirmText: "This permanently deletes the database, every backup and the vault key.",
        run: (confirmed) => engine(["uninstall", "--purge", ...(confirmed ? ["--yes"] : [])]),
      },
    ],
  },
];

// "Diagnose & repair" submenu — the things that actually go wrong.
const REPAIR = [
  { id: "r-doctor", label: "Diagnose (doctor)", hint: "run every check", run: () => engine(["doctor"]) },
  { id: "r-restart", label: "Restart service", hint: "unstick a hung process", run: () => run(["systemctl", ["restart", UNIT]], {}) },
  { id: "r-perms", label: "Fix ownership of data/", hint: "service user", run: () => run(["chown", ["-R", `${SERVICE_USER}:${SERVICE_USER}`, join(REPO, "data")]], {}) },
  { id: "r-migrate", label: "Re-run migrations", hint: "when a column is missing", run: () => safeMigrate() },
  { id: "r-admins", label: "List admins & roles", hint: "incl. hidden owner, no passwords", run: () => engine(["admins"]) },
  { id: "r-promote-admin", label: "Promote admin to owner", hint: "primary-admin lockout recovery", danger: true, run: () => promoteAdmin() },
  { id: "r-rebuild", label: "Clean & rebuild", hint: "when the output looks wrong", danger: true, run: rebuild },
  { id: "r-disk", label: "Clean disk", hint: "apt cache · journal · old backups", danger: true, run: cleanDisk },
];

// ------------------------------------------------------------------ actions

async function restoreBackup(confirmed) {
  const path = (await askText("Backup archive path (e.g. /root/camp-attendance-backup-….tar.gz): ")).trim();
  if (!path) return print("cancelled — no backup file given");
  if (!existsSync(path)) {
    print(`${C.red}✗ backup file not found: ${path}${C.reset}`);
    return false;
  }
  // The menu already confirmed; direct CLI runs let the engine ask itself.
  return engine(["restore", path, ...(confirmed ? ["--yes"] : [])]);
}

// Primary-admin lockout recovery: the engine snapshots the database, then
// promotes the named existing admin to owner in both role tables.
async function promoteAdmin() {
  const username = (await askText("Username to promote to primary admin (owner): ")).trim();
  if (!username) return print("cancelled — no username given");
  if (/\s/.test(username)) {
    print(`${C.red}✗ "${username}" is not a single username${C.reset}`);
    return false;
  }
  return engine(["promote-admin", username]);
}

async function changeDomain() {
  const domain = (await askText("New domain (its DNS must already point at this server): ")).trim().toLowerCase();
  if (!domain) return print("cancelled — no domain given");
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain)) {
    print(`${C.red}✗ "${domain}" does not look like a domain name${C.reset}`);
    return false;
  }
  return engine(["domain", domain]);
}

// Migrations run as root, so the database, its -wal/-shm siblings and the
// vault key come out root-owned while the service is unprivileged: without
// the chown the next write fails. And no migration without a snapshot first.
async function safeMigrate() {
  const env = { ...process.env, DATABASE_PATH: DB };
  const backed = await run(["node", ["scripts/backup-db.ts"]], { cwd: REPO, env });
  if (backed === false) {
    print("✗ backup failed — refusing to migrate without a snapshot");
    return false;
  }
  const ok = await run(["node", ["scripts/migrate.ts"]], { cwd: REPO, env });
  await run(["chown", ["-R", `${SERVICE_USER}:${SERVICE_USER}`, join(REPO, "data")]], {});
  return ok;
}

async function integrity() {
  const out = await sh("node", ["-e",
    `const D=require("better-sqlite3");const db=new D(process.env.DATABASE_PATH,{readonly:true});
     console.log("integrity:", db.pragma("integrity_check")[0].integrity_check);
     console.log("foreign_keys:", db.pragma("foreign_keys")[0].foreign_keys);
     for (const t of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all())
       console.log("  ", t.name, db.prepare("SELECT COUNT(*) c FROM "+t.name).get().c);
     db.close()`],
    { cwd: REPO, env: { ...process.env, DATABASE_PATH: DB } });
  print(out || "could not read the database");
}

async function listBackups() {
  const dir = join(REPO, "backups");
  if (!existsSync(dir)) return print("no backups folder yet");
  const files = readdirSync(dir).filter((f) => f.endsWith(".db")).sort().reverse().slice(0, 10);
  if (!files.length) return print("no backups taken yet");
  print(files.map((f) => {
    const st = statSync(join(dir, f));
    const key = existsSync(join(dir, f + ".key")) ? " +key" : " no key";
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
    ["find", [join(REPO, "backups"), "-name", "*.db.key", "-mtime", "+14", "-delete"]],
  ]) await run([c, a], {});
  const df = await sh("df", ["-h", "/"]);
  print(df.split("\n").slice(-1)[0]);
}

async function liveLogs() {
  print(`${C.dim}Ctrl+C to exit${C.reset}\n`);
  leaveMenuMode();
  try {
    await new Promise((res) => {
      const p = spawn("journalctl", ["-u", UNIT, "-n", "40", "-f"], { stdio: "inherit" });
      p.on("exit", res);
      p.on("error", res);
      const stop = () => { p.kill("SIGINT"); res(); };
      process.once("SIGINT", stop);
    });
  } finally {
    enterMenuMode();
  }
}

function run([cmd, args], opts = {}) {
  return new Promise((done) => {
    // A child that inherits the terminal (update, setup, uninstall) may
    // prompt; raw mode and a hidden cursor would eat its input and output.
    if (opts.raw) leaveMenuMode();
    const p = spawn(cmd, args, {
      cwd: opts.cwd ?? REPO,
      env: opts.env ?? process.env,
      stdio: opts.raw ? "inherit" : ["ignore", "pipe", "pipe"],
    });
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      if (opts.raw) enterMenuMode();
      done(ok);
    };
    // A command that cannot be started at all (missing binary, no execute
    // permission) emits 'error' and never 'exit' — without this listener the
    // whole menu dies with an unhandled error event.
    p.on("error", (e) => {
      print(`${C.red}✗ could not run ${cmd}: ${e.code ?? e.message}${C.reset}`);
      finish(false);
    });
    if (opts.raw) {
      p.on("exit", (code) => finish(code === 0));
      return;
    }
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("exit", (code) => {
      print((out.trim() || "(no output)") + (code === 0 ? "" : `\n${C.red}exit ${code}${C.reset}`));
      finish(code === 0);
    });
  });
}

// ------------------------------------------------------------------ display
let menuActive = false;
let menuStack = [];

function enterMenuMode() {
  if (!menuActive || !process.stdin.isTTY) return;
  process.stdout.write("\x1b[?25l");
  process.stdin.setRawMode?.(true);
}
function leaveMenuMode() {
  if (!process.stdin.isTTY) return;
  process.stdin.setRawMode?.(false);
  process.stdout.write("\x1b[?25h");
}
function cleanup() {
  menuActive = false;
  leaveMenuMode();
  process.stdin.pause();
}

function draw(frame) {
  const width = 64;
  const rows = [];
  rows.push(`\x1b[2J\x1b[H${C.cyan}${C.bold}  sarv${C.reset} ${C.grey}· ${frame.title}${C.reset}`);
  rows.push(`  ${C.grey}${REPO}${C.reset}`);
  rows.push(C.grey + "  " + "─".repeat(width) + C.reset);
  frame.items.forEach((it, i) => {
    const on = i === frame.cursor;
    const arrow = on ? `${C.cyan}▸${C.reset}` : " ";
    const num = `${C.grey}${i + 1}${C.reset}`;
    const label = it.label.padEnd(30);
    const shown = on ? `${C.sel}${label}${C.reset}` : label;
    const bang = it.danger ? `${C.red}!${C.reset} ` : "  ";
    const hint = it.hint ? `${C.grey}${it.hint}${C.reset}` : "";
    rows.push(`  ${arrow} ${num} ${shown}${bang}${hint}`);
  });
  rows.push(C.grey + "  " + "─".repeat(width) + C.reset);
  rows.push(`  ${C.grey}${frame.foot}${C.reset}`);
  process.stdout.write(rows.join("\n") + "\n");
}

async function menu(title, items, foot = "↑↓ move · Enter select · 1-9 jump · q quit") {
  menuStack.push({ title, items, foot, cursor: 0 });
  await loop();
}

async function loop() {
  for (;;) {
    const frame = menuStack[menuStack.length - 1];
    draw(frame);
    const key = await readKey();
    if (key === "up" || key === "k") {
      frame.cursor = (frame.cursor - 1 + frame.items.length) % frame.items.length;
    } else if (key === "down" || key === "j") {
      frame.cursor = (frame.cursor + 1) % frame.items.length;
    } else if (/^[1-9]$/.test(key)) {
      const n = Number(key) - 1;
      if (n < frame.items.length) { frame.cursor = n; return choose(frame.items[n]); }
    } else if (key === "enter") {
      return choose(frame.items[frame.cursor]);
    } else if (key === "esc" || key === "q" || key === "backspace") {
      if (menuStack.length > 1) menuStack.pop();
      else { cleanup(); process.exit(0); }
    }
  }
}

async function confirmDanger(item) {
  if (item.confirmWord) {
    print(`\n${C.yellow}${item.confirmText}${C.reset}`);
    const answer = await askText(`Type ${item.confirmWord} to continue, anything else cancels: `);
    return answer.trim() === item.confirmWord;
  }
  print(`\n${C.yellow}▸ ${item.label} — are you sure? [y/N] ${C.reset}`);
  const key = await readKey();
  print(key === "y" ? "y" : "cancelled");
  return key === "y";
}

async function choose(item) {
  if (item.quit) { cleanup(); process.exit(0); }
  if (item.children === "repair") {
    return menu("Diagnose & repair", REPAIR, "↑↓ move · Enter run · Esc back");
  }
  if (item.section) {
    return menu(item.section.title, item.section.items, "↑↓ move · Enter run · Esc back");
  }
  if (item.danger && !(await confirmDanger(item))) {
    return loop();
  }
  print(`\n${C.cyan}▸ ${item.label}${C.reset} ${C.grey}…${C.reset}\n`);
  let ok;
  try {
    // Danger items were just confirmed above, so the engine must not ask
    // a second time; direct CLI runs pass no confirmation and it asks there.
    ok = await item.run(item.danger === true);
  } catch (e) {
    print(`${C.red}✗ ${e.message}${C.reset}`);
    ok = false;
  }
  // After an uninstall the CLI itself is gone; returning to its menu would
  // offer actions against a site that no longer exists.
  if (item.exitAfter && ok !== false) { cleanup(); process.exit(0); }
  print(`\n${C.dim}any key to return to the menu${C.reset}`);
  await readKey();
  // loop() returned choose(...), so without this the menu would exit after a
  // single action; redraw the current level, cursor where the user left it.
  return loop();
}

// ------------------------------------------------------------------- input
function readKey() {
  return new Promise((res) => {
    const onData = (buf) => {
      const s = buf.toString("utf8");
      process.stdin.off("data", onData);
      process.stdin.pause();
      if (s === "\r" || s === "\n") return res("enter");
      if (s === "\x1b[A" || s === "\x1bOA") return res("up");
      if (s === "\x1b[B" || s === "\x1bOB") return res("down");
      if (s === "\x1b" || s === "\x03") return res("esc");
      if (s === "\x7f" || s === "\b") return res("backspace");
      res(/^[0-9a-zA-Z]$/.test(s) ? s.toLowerCase() : "other");
    };
    process.stdin.on("data", onData);
    process.stdin.resume();
  });
}

// Line input for prompts (domain, typed confirmations). The menu runs in
// raw mode, so hand the terminal back for the duration of the question.
async function askText(question) {
  leaveMenuMode();
  // readKey() pauses stdin after every keypress; readline will not resume
  // a paused stream on its own, so the prompt would never see the answer.
  process.stdin.resume();
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
    enterMenuMode();
  }
}

// ------------------------------------------------------------------- entry
const cmd = process.argv[2];
// Commands the bash engine implements; passed through with their arguments
// before the menu lookup, which would otherwise call them unknown. `doctor`
// and `update` are also menu entries, but with arguments (update --check)
// they belong to the engine.
const ENGINE_COMMANDS = new Set(["setup", "domain", "update", "uninstall", "restore", "status", "backup", "cert", "logs", "doctor", "admins", "promote-admin"]);

function startMenu(title, items, foot, usage) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    print(`${title} needs a TTY. Subcommands:`);
    print("  " + usage);
    process.exit(1);
  }
  menuActive = true;
  enterMenuMode();
  menu(title, items, foot).catch(() => {});
}

function runEngine(args) {
  const e = spawn("bash", [ENGINE, ...args], {
    stdio: "inherit",
    env: { ...process.env, CAMP_REPO_DIR: REPO },
  });
  e.on("error", (err) => { print(`✗ could not run the sarv engine: ${err.message}`); process.exit(1); });
  e.on("exit", (code) => process.exit(code ?? 0));
}

if (!cmd) {
  startMenu(
    "Main menu",
    [
      ...SECTIONS.map((s) => ({ id: s.title, label: s.title, hint: s.hint, section: s })),
      { id: "quit", label: "Quit", hint: "q", quit: true },
    ],
    "↑↓ move · Enter select · 1-9 jump · q quit",
    [...SECTIONS.flatMap((s) => s.items.map((i) => i.id)), "repair"].join(" · "),
  );
} else if (cmd === "repair") {
  startMenu("Diagnose & repair", REPAIR, "↑↓ move · Enter run · Esc back", REPAIR.map((i) => i.id).join(" · "));
} else if (cmd === "help" || cmd === "-h" || cmd === "--help") {
  print("sarv — server operations menu\n");
  for (const s of SECTIONS) {
    print(`${C.cyan}${s.title}${C.reset}`);
    for (const i of s.items) print(`  ${i.id.padEnd(14)} ${i.label} ${C.grey}— ${i.hint}${C.reset}`);
    print("");
  }
  print(`${C.cyan}Engine commands${C.reset}`);
  print(`  ${"setup".padEnd(14)} Install / reconfigure ${C.grey}— sarv setup --domain example.com${C.reset}`);
  print(`  ${"domain".padEnd(14)} Change domain ${C.grey}— sarv domain example.com (data is kept)${C.reset}`);
  print(`  ${"admins".padEnd(14)} List admins & roles ${C.grey}— incl. hidden owner, no passwords${C.reset}`);
  print(`  ${"promote-admin".padEnd(14)} Promote admin to owner ${C.grey}— sarv promote-admin <username> (lockout recovery)${C.reset}`);
  print(`  ${"uninstall".padEnd(14)} Remove the site ${C.grey}— --backup saves data to /root first, --purge deletes it${C.reset}`);
  print(`  ${"restore".padEnd(14)} Restore a backup ${C.grey}— sarv restore /root/camp-attendance-backup-….tar.gz${C.reset}`);
  print(`  ${"repair".padEnd(14)} Repair submenu`);
} else if (ENGINE_COMMANDS.has(cmd)) {
  // Engine commands win over same-named menu entries: `sarv logs` prints the
  // last 100 lines (the menu entry follows them), `sarv backup` keeps the
  // engine's root check, and `sarv uninstall` asks its own confirmation.
  runEngine(process.argv.slice(2));
} else {
  const all = [...SECTIONS.flatMap((s) => s.items), ...REPAIR];
  const found = all.find((i) => i.id === cmd);
  if (found && typeof found.run === "function") {
    // Actions like integrity and backups return nothing when they succeed,
    // so only an explicit `false` is a failure — otherwise every successful
    // run exited 1 and misled anything scripting against it.
    Promise.resolve()
      .then(() => found.run(false))
      .then((ok) => process.exit(ok === false ? 1 : 0))
      .catch((e) => { print(`✗ ${e?.message ?? e}`); process.exit(1); });
  } else if (found) {
    const kids = found.children === "repair" ? REPAIR : (found.section?.items ?? []);
    print(`${found.label} is a submenu — ids:`);
    for (const k of kids) print(`  ${k.id.padEnd(14)} ${k.label}`);
    process.exit(0);
  } else {
    print(`unknown: ${cmd} — sarv help`);
    process.exit(1);
  }
}
