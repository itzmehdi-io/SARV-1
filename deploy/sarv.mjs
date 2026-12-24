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
  (existsSync(join(guess, "deploy", "sarv.sh")) ? guess : "/srv/camp-attendance");
const UNIT = "camp-attendance.service";
const CAMP = join(REPO, "deploy", "sarv.sh");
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
    title: "Operations",
    items: [
      { id: "status", label: "System status", hint: "service · disk · cert · git", run: () => run([CAMP, ["status"]], { raw: true }) },
      { id: "doctor", label: "Diagnose & repair", hint: "find problems and fix them", children: "repair" },
      { id: "update", label: "Full update", hint: "git pull → npm ci → build → restart", danger: true, run: () => run([CAMP, ["update"]], { raw: true }) },
    ],
  },
  {
    title: "Install",
    items: [
      { id: "deps", label: "System packages", hint: "nginx · certbot · git · build tools", run: () => run(["apt-get", ["install", "-y", "--no-install-recommends", "git", "curl", "ca-certificates", "nginx", "certbot", "python3-certbot-nginx", "python3", "make", "g++", "pkg-config"]], {}) },
      { id: "npm", label: "Node dependencies", hint: "npm ci", run: () => run(["npm", ["ci", "--silent"]], { cwd: REPO }) },
      { id: "migrate", label: "Run migrations", hint: "drizzle → sqlite", run: () => safeMigrate() },
    ],
  },
  {
    title: "Database",
    items: [
      { id: "integrity", label: "Integrity check", hint: "PRAGMA integrity_check", run: integrity },
      { id: "vacuum", label: "Free disk space", hint: "VACUUM", danger: true, run: () => run(["node", ["-e", `const D=require("better-sqlite3");const db=new D(process.env.DATABASE_PATH);db.pragma("wal_checkpoint(TRUNCATE)");db.exec("VACUUM");console.log("ok",require("fs").statSync(process.env.DATABASE_PATH).size,"bytes");db.close()`]], { cwd: REPO, env: { ...process.env, DATABASE_PATH: DB } }) },
      { id: "backup", label: "Back up database", hint: "snapshot + encryption key", run: () => run(["node", ["scripts/backup-db.ts"]], { cwd: REPO, env: { ...process.env, DATABASE_PATH: DB } }) },
      { id: "backups", label: "List backups", hint: "recent copies", run: listBackups },
    ],
  },
  {
    title: "Service",
    items: [
      { id: "restart", label: "Restart", hint: "systemctl restart", run: () => run(["systemctl", ["restart", UNIT]], {}) },
      { id: "stop", label: "Stop", hint: "systemctl stop", danger: true, run: () => run(["systemctl", ["stop", UNIT]], {}) },
      { id: "logs", label: "Live logs", hint: "journalctl -f", run: liveLogs },
      { id: "cert", label: "Renew certificate", hint: "certbot renew", run: () => run([CAMP, ["cert"]], { raw: true }) },
    ],
  },
];

// "Diagnose & repair" submenu — the things that actually go wrong.
const REPAIR = [
  { id: "r-doctor", label: "Diagnose (doctor)", hint: "run every check", run: () => run([CAMP, ["doctor"]], { raw: true }) },
  { id: "r-restart", label: "Restart service", hint: "unstick a hung process", run: () => run(["systemctl", ["restart", UNIT]], {}) },
  { id: "r-perms", label: "Fix ownership of data/", hint: "service user", run: () => run(["chown", ["-R", "camp-attendance:camp-attendance", join(REPO, "data")]], {}) },
  { id: "r-migrate", label: "Re-run migrations", hint: "when a column is missing", run: () => safeMigrate() },
  { id: "r-rebuild", label: "Clean & rebuild", hint: "when the output looks wrong", danger: true, run: rebuild },
  { id: "r-disk", label: "Clean disk", hint: "apt cache · journal · old backups", run: cleanDisk },
];

// ------------------------------------------------------------------ actions

// `sarv update` will not migrate without a snapshot, and migrations run as
// root — so the menu has to do both or it leaves a root-owned database the
// unprivileged unit cannot write to.
async function safeMigrate() {
  const env = { ...process.env, DATABASE_PATH: DB };
  const backed = await run(["node", ["scripts/backup-db.ts"]], { cwd: REPO, env });
  if (backed === false) {
    print("✗ backup failed — refusing to migrate without a snapshot");
    return false;
  }
  const ok = await run(["node", ["scripts/migrate.ts"]], { cwd: REPO, env });
  await run(["chown", ["-R", "camp-attendance:camp-attendance", join(REPO, "data")]], {});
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
    let settled = false;
    const finish = (ok) => { if (!settled) { settled = true; done(ok); } };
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
const print = (s) => process.stdout.write(String(s) + "\n");
// `sarv help | head -3` closes stdout under us; that is a normal way to use a
// CLI, not a failure worth a stack trace.
process.stdout.on("error", (e) => { if (e.code === "EPIPE") process.exit(0); });
process.stderr.on("error", (e) => { if (e.code === "EPIPE") process.exit(0); });
const ENGINE_COMMANDS = new Set(["setup","update","status","backup","cert","logs","doctor"]);
let menuStack = [];
let cursor = 0;

function draw(title, items, foot) {
  const rows = [];
  rows.push(`\x1b[2J\x1b[H${C.cyan}${C.bold}  sarv${C.reset} ${C.grey}· ${title}${C.reset}`);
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

async function menu(title, items, foot = "↑↓ move · Enter select · q quit") {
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
    return menu("Repair", REPAIR, "Esc back · ↑↓ move · Enter run");
  }
  if (item.section) {
    cursor = 0;
    return menu(item.section.title, item.section.items, "Esc back · ↑↓ move · Enter run");
  }
  print(`\n${C.cyan}▸ ${item.label}${C.reset} ${C.grey}…${C.reset}\n`);
  try {
    await item.run();
  } catch (e) {
    print(`${C.red}✗ ${e.message}${C.reset}`);
  }
  print(`\n${C.dim}any key to return to the menu${C.reset}`);
  await readKey();
  // loop() returned choose(...), so without this the menu would exit after a
  // single action; redraw the current level of the stack.
  cursor = 0;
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

function startMenu(title, items, foot, usage) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    print(`${title} needs a TTY. Subcommands:`);
    print("  " + usage);
    process.exit(1);
  }
  process.stdout.write("\x1b[?25l");
  process.stdin.setRawMode?.(true);
  menu(title, items, foot).catch(() => {});
}

if (!cmd) {
  startMenu(
    "Main menu",
    [
      ...SECTIONS.map((s) => ({ id: s.id, label: s.title, hint: `${s.items.length} items`, section: s })),
      { id: "quit", label: "Quit", hint: "q", quit: true },
    ],
    "↑↓ move · Enter select · q quit",
    [...SECTIONS.flatMap((s) => s.items.map((i) => i.id)), "repair"].join(" · "),
  );
} else if (cmd === "repair") {
  startMenu("Repair", REPAIR, "Esc back · ↑↓ move · Enter run", REPAIR.map((i) => i.id).join(" · "));
} else if (cmd === "help" || cmd === "-h" || cmd === "--help") {
  print("sarv — server operations menu\n");
  for (const s of SECTIONS) {
    print(`${C.cyan}${s.title}${C.reset}`);
    for (const i of s.items) print(`  ${i.id.padEnd(10)} ${i.label} ${C.grey}— ${i.hint}${C.reset}`);
    print("");
  }
  print(`  repair       repair submenu`);
} else {
  // Commands the bash engine implements but the menu does not list (setup,
  // and anything passed with extra arguments) go straight to it — checked
  // before the menu lookup, which would call them unknown.
  if (ENGINE_COMMANDS.has(cmd)) {
    const e = spawn("bash", [join(REPO, "deploy", "sarv.sh"), cmd, ...process.argv.slice(3)],
                    { stdio: "inherit" });
    e.on("exit", (code) => process.exit(code ?? 0));
  } else {
  const all = [...SECTIONS.flatMap((s) => s.items), ...REPAIR];
  const found = all.find((i) => i.id === cmd);
  if (!found) { print(`unknown: ${cmd} — ` + `sarv help`); process.exit(1); }
  if (typeof found.run !== "function") {
    // A section entry such as `doctor` has no menu action of its own, but the
    // engine behind it does — run it rather than printing an error, so
    // `sarv doctor` diagnoses and `sarv setup` is a real command.
    if (ENGINE_COMMANDS.has(found.id)) {
      const e = spawn("bash", [join(REPO, "deploy", "sarv.sh"), found.id, ...process.argv.slice(3)],
                      { stdio: "inherit" });
      e.on("exit", (code) => process.exit(code ?? 0));
    } else {
    const kids = found.children === "repair" ? REPAIR : (found.section?.items ?? []);
    print(`${found.label} is a submenu — ids:`);
      for (const k of kids) print(`  ${k.id.padEnd(10)} ${k.label}`);
      process.exit(0);
    }
  }
  // Actions like integrity, backups, rebuild and logs return nothing when
  // they succeed, so only an explicit `false` is a failure — otherwise every
  // successful run exited 1 and misled anything scripting against it.
  Promise.resolve()
    .then(() => found.run())
    .then((ok) => process.exit(ok === false ? 1 : 0))
    .catch((e) => { print(`✗ ${e?.message ?? e}`); process.exit(1); });
  }
}
