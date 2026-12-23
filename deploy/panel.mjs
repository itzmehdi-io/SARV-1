/**
 * camp panel — a local control panel for this server.
 *
 *   camp panel               serve on 127.0.0.1:3001
 *   camp panel --port 4000   pick another port
 *   camp panel --bind IP     bind somewhere else (see the warning below)
 *
 * Deliberately narrow. It is reached from inside the machine — usually
 * through `ssh -L 3001:127.0.0.1:3001 root@host` — and it exposes a fixed
 * list of operations rather than a shell: there is no field anywhere in
 * this file that takes a command from the client. Every mutating request
 * carries the token from data/.panel-token, compared in constant time.
 *
 * Binding to anything other than loopback puts a command runner within
 * reach of the network, so it needs both a flag and a typed confirmation.
 */
import { createServer } from "node:http";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const DATA = process.env.CAMP_DATA ?? join(REPO, "data");
const UNIT = process.env.CAMP_UNIT ?? "camp-attendance";
const NODE = process.env.CAMP_NODE ?? process.execPath;

// ---------------------------------------------------------------- arguments
let port = 3001;
let bind = "127.0.0.1";
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--port") port = Number(argv[++i]);
  else if (argv[i] === "--bind") bind = argv[++i];
  else if (argv[i] === "-h" || argv[i] === "--help") {
    console.log("camp panel [--port 3001] [--bind 127.0.0.1]");
    process.exit(0);
  } else {
    console.error(`unknown option: ${argv[i]}`);
    process.exit(1);
  }
}
const isLoopback = bind === "127.0.0.1" || bind === "::1" || bind === "localhost";
if (!isLoopback && process.env.CAMP_PANEL_I_KNOW !== "yes") {
  console.error(
    `refusing to bind ${bind}: this panel runs privileged operations.\n` +
      `Leave it on 127.0.0.1 and use an SSH tunnel:\n` +
      `  ssh -L ${port}:127.0.0.1:${port} root@<server>\n` +
      `If you really mean it, re-run with CAMP_PANEL_I_KNOW=yes.`,
  );
  process.exit(1);
}

// --------------------------------------------------------------------- token
mkdirSync(DATA, { recursive: true, mode: 0o700 });
const tokenFile = join(DATA, ".panel-token");
let token;
if (existsSync(tokenFile)) {
  token = readFileSync(tokenFile, "utf8").trim();
} else {
  token = randomBytes(32).toString("hex");
  writeFileSync(tokenFile, token, { mode: 0o600 });
}
const auditFile = join(DATA, ".panel-audit");
const audit = (entry) => {
  try {
    appendFileSync(auditFile, `${new Date().toISOString()} ${entry}\n`, { mode: 0o600 });
  } catch {
    /* the panel keeps working even if the audit trail cannot be written */
  }
};

function authorised(req, url) {
  const header = req.headers.authorization ?? "";
  const supplied =
    header.startsWith("Bearer ") ? header.slice(7) : url.searchParams.get("token") ?? "";
  const a = Buffer.from(String(supplied));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ----------------------------------------------------------------- whitelisted
// Every entry is a fixed argv. Nothing from the request reaches the shell.
const ACTIONS = {
  status: { label: "وضعیت", kind: "read" },
  update: {
    label: "به‌روزرسانی کامل",
    kind: "write",
    argv: ["git", ["fetch", "--quiet"], { cwd: REPO }],
  },
  backup: { label: "پشتیبان‌گیری", kind: "write", camp: ["backup"] },
  doctor: { label: "بررسی سلامت", kind: "read", camp: ["doctor"] },
  logs: { label: "لاگ سرویس", kind: "read", journal: 120 },
  start: { label: "شروع سرویس", kind: "write", systemctl: ["start"] },
  stop: { label: "توقف سرویس", kind: "write", systemctl: ["stop"] },
  restart: { label: "راه‌اندازی مجدد", kind: "write", systemctl: ["restart"] },
  deps: {
    label: "نصب پکیج‌های سیستم",
    kind: "write",
    argv: [
      "apt-get",
      ["install", "-y", "--no-install-recommends",
        "git", "curl", "ca-certificates", "nginx", "certbot",
        "python3-certbot-nginx", "python3", "make", "g++", "pkg-config"],
      {},
    ],
  },
  npm: { label: "همگام‌سازی وابستگی‌ها (npm ci)", kind: "write", npmci: true },
};

const CAMP = join(REPO, "deploy", "camp");

function runAction(name) {
  const spec = ACTIONS[name];
  if (!spec) return Promise.reject(new Error("unknown action"));

  let file;
  let args;
  const opts = { cwd: REPO, env: process.env, maxBuffer: 8 * 1024 * 1024 };

  if (spec.camp) {
    file = "bash";
    args = [CAMP, ...spec.camp];
  } else if (spec.systemctl) {
    file = "systemctl";
    args = [spec.systemctl[0], UNIT];
  } else if (spec.journal) {
    file = "journalctl";
    args = ["-u", UNIT, "-n", String(spec.journal), "--no-pager"];
  } else if (spec.npmci) {
    file = "npm";
    args = ["ci", "--silent"];
  } else if (spec.argv) {
    file = spec.argv[0];
    args = spec.argv[1];
    Object.assign(opts, spec.argv[2] ?? {});
  } else {
    return Promise.reject(new Error("action has no command"));
  }

  // "update" is the one multi-step operation: pull, install, build, restart.
  if (name === "update") {
    return new Promise((done) => {
      const steps = [
        ["git", ["fetch", "--quiet"]],
        ["git", ["merge", "--ff-only", "@{u}"]],
        ["npm", ["ci", "--silent"]],
        ["npm", ["run", "build"]],
        ["systemctl", ["restart", UNIT]],
      ];
      let out = "";
      const next = (i) => {
        if (i >= steps.length) return done({ ok: true, output: out });
        const [f, a] = steps[i];
        execFile(f, a, opts, (err, stdout, stderr) => {
          out += `\n$ ${f} ${a.join(" ")}\n${stdout}${stderr}`;
          if (err) return done({ ok: false, output: out + `\n✗ ${err.message}` });
          next(i + 1);
        });
      };
      next(0);
    });
  }

  return new Promise((done) => {
    execFile(file, args, opts, (err, stdout, stderr) => {
      done({
        ok: !err,
        output: `${stdout}${stderr}`.slice(-20000) + (err ? `\n✗ ${err.message}` : ""),
      });
    });
  });
}

// --------------------------------------------------------------------- state
function sh(cmd, args, opts = {}) {
  return new Promise((res) => {
    execFile(cmd, args, { timeout: 5000, ...opts }, (e, so) =>
      res(e ? "" : String(so).trim()),
    );
  });
}

async function readState() {
  const [service, uptime, disk, mem, gitHead, gitAhead, cert, keyAge] = await Promise.all([
    sh("systemctl", ["is-active", UNIT]),
    sh("systemctl", ["show", "-p", "ActiveEnterTimestamp", "--value", UNIT]),
    sh("df", ["-h", "/"]),
    sh("free", ["-m"]),
    sh("git", ["-C", REPO, "rev-parse", "--short", "HEAD"]),
    sh("git", ["-C", REPO, "rev-list", "--count", "@{u}..HEAD"]),
    sh("certbot", ["certificates"]),
    (async () => {
      try {
        return String(statSync(join(DATA, ".password-key")).mtime.toISOString());
      } catch {
        return "";
      }
    })(),
  ]);

  const memLine = mem.split("\n")[1] ?? "";
  // free -m: "Mem: total used free shared buff/cache available" → index 6.
  const [, total, used, , , , avail] = memLine.split(/\s+/);
  const diskLine = disk.split("\n")[1] ?? "";
  const [, , diskUsed, diskAvail, diskPct] = diskLine.split(/\s+/);
  // certbot prints one dashed rule at the top and one at the bottom, not
  // between certificates, so splitting on the rule collapses all six into a
  // single record and the first name wins. Take the slice from the matching
  // "Certificate Name" up to the next one instead.
  const names = [...cert.matchAll(/^\s*Certificate Name:\s*(.+)$/gm)];
  const origin = await sh("grep", [
    "-oP",
    "(?<=^Environment=PUBLIC_ORIGIN=).*",
    `/etc/systemd/system/${UNIT}.service`,
  ]);
  const domain = origin.replace(/^https?:\/\//, "").split("/")[0];
  let pick = names.findIndex((m) => m[1].trim() === domain);
  if (pick < 0) pick = 0; // no cert for this domain: show whatever exists
  const start = names[pick]?.index ?? -1;
  const end = names[pick + 1]?.index ?? cert.length;
  const chosen = start >= 0 ? cert.slice(start, end) : "";
  const certName = (chosen.match(/^\s*Certificate Name:\s*(.+)$/m) ?? [])[1];
  const certExpiry = (chosen.match(/^\s*Expiry Date:\s*(.+?)\s*\(/m) ?? [])[1];

  let backups = [];
  try {
    const { readdirSync } = await import("node:fs");
    backups = readdirSync(join(REPO, "backups"))
      .filter((n) => n.endsWith(".db"))
      .sort()
      .reverse()
      .slice(0, 5);
  } catch {
    /* no backups yet */
  }

  return {
    service,
    uptime,
    gitHead,
    gitAhead: Number(gitAhead) || 0,
    memory: { total: Number(total) || 0, used: Number(used) || 0, available: Number(avail) || 0 },
    disk: { used: diskUsed, available: diskAvail, percent: diskPct },
    cert: certName ? `${certName} — تا ${certExpiry ?? "؟"}` : "بدون گواهی",
    keyAge,
    backups,
    unit: UNIT,
    port,
  };
}

// ----------------------------------------------------------------------- html
const PAGE = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>پنل سرور — کمپ</title><style>
:root{--bg:#0b1220;--card:#121b2e;--line:#1e2a44;--tx:#e6edf7;--dim:#8ea3c4;
--ok:#22c55e;--bad:#ef4444;--warn:#f59e0b;--acc:#3b82f6}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);
font:15px/1.7 Vazirmatn,system-ui,Tahoma,sans-serif;padding:24px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 10px;color:var(--dim)}
.sub{color:var(--dim);font-size:13px;margin-bottom:20px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px}
.k{color:var(--dim);font-size:12px}.v{font-size:19px;font-weight:700;margin-top:4px;
font-variant-numeric:tabular-nums}
.pill{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:700}
.on{background:rgba(34,197,94,.15);color:var(--ok)}.off{background:rgba(239,68,68,.15);color:var(--bad)}
.btns{display:flex;flex-wrap:wrap;gap:10px}
button{background:var(--acc);border:0;color:#fff;padding:10px 16px;border-radius:10px;
font:600 14px inherit;cursor:pointer}button:disabled{opacity:.45;cursor:not-allowed}
button.ghost{background:#1a2540;border:1px solid var(--line)}
pre{background:#0a1020;border:1px solid var(--line);border-radius:10px;padding:12px;
white-space:pre-wrap;word-break:break-word;font-size:12.5px;max-height:46vh;overflow:auto;
direction:ltr;text-align:left;min-height:60px}
.tok{display:flex;gap:8px;align-items:center;background:var(--card);border:1px solid var(--line);
border-radius:12px;padding:12px 14px;margin-bottom:18px}
input{flex:1;background:#0a1020;border:1px solid var(--line);color:var(--tx);
padding:9px 12px;border-radius:9px;font:14px inherit}
.mut{color:var(--dim);font-size:12.5px}
</style></head><body>
<h1>پنل سرور</h1><div class="sub">فقط از داخل سرور · با دستور <code>ssh -L 3001:127.0.0.1:3001 root@host</code> از بیرون باز کنید</div>
<div class="tok"><input id="token" type="password" placeholder="توکن پنل (data/.panel-token)"><button class="ghost" onclick="save()">ثبت</button><span id="tokState" class="mut"></span></div>
<div class="grid" id="cards"></div>
<h2>عملیات</h2><div class="btns" id="acts"></div>
<h2>خروجی</h2><pre id="out">آماده…</pre>
<script>
const A=[["status","وضعیت",0],["update","به‌روزرسانی کامل",1],["backup","پشتیبان‌گیری",1],
["doctor","بررسی سلامت",0],["logs","لاگ سرویس",0],["npm","npm ci",1],
["deps","نصب پکیج سیستم",1],["start","شروع",1],["stop","توقف",1],["restart","راه‌اندازی مجدد",1]];
const $=i=>document.getElementById(i);
const tok=()=>localStorage.getItem('panelToken')||'';
function save(){localStorage.setItem('panelToken',$('token').value.trim());load();}
$('token').value=tok();
function card(k,v,extra){return '<div class="card"><div class="k">'+k+'</div><div class="v">'+v+(extra||'')+'</div></div>'}
async function load(){
 const r=await fetch('/api/state',{headers:{Authorization:'Bearer '+tok()}});
 if(!r.ok){$('tokState').textContent=r.status===401?'توکن نادرست':'خطا';return}
 $('tokState').textContent='توکن ثبت شد ✓';
 const s=await r.json();
 $('cards').innerHTML=
  card('وضعیت سرویس','<span class="pill '+(s.service==='active'?'on':'off')+'">'+s.service+'</span>')+
  card('کامیت',s.gitHead+(s.gitAhead?' <span class="pill off">+'+s.gitAhead+'</span>':' <span class="pill on">هم‌تراز</span>'))+
  card('دیسک',s.disk.percent,s.disk.used?' <span class="k">/'+s.disk.available+' آزاد</span>':'')+
  card('حافظه',s.memory.used+'MB <span class="k">از '+s.memory.total+'MB</span>')+
  card('گواهی',s.cert)+
  card('آخرین بکاپ',(s.backups[0]||'—').replace('camp-attendance-','').replace('.db',''));
}
async function run(a,label,wouldConfirm){
 if(wouldConfirm&&!confirm('«'+label+'» اجرا شود؟'))return;
 $('out').textContent='در حال اجرا…';$('out').dataset.busy='1';paint();
 const r=await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json',
  Authorization:'Bearer '+tok()},body:JSON.stringify({action:a})});
 const j=await r.json().catch(()=>({ok:false,output:'پاسخ نامعتبر'}));
 $('out').textContent=(j.ok?'✓ ':'✗ ')+(j.output||'');delete $('out').dataset.busy;paint();
 if(a==='status'||a==='update')load();
}
function paint(){
 $('acts').innerHTML=A.map(([k,l,c])=>'<button class="'+(c?'':'ghost')+'" '+
  ($('out').dataset.busy?'disabled':'')+' onclick="run(\\''+k+'\\','+JSON.stringify(l)+','+c+')">'+l+'</button>').join('');
}
paint();load();setInterval(load,15000);
</script></body></html>`;

// --------------------------------------------------------------------- server
const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);
  if (!authorised(req, url)) {
    res.writeHead(401, { "content-type": "application/json" });
    return res.end(JSON.stringify({ ok: false, error: "unauthorized" }));
  }

  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(PAGE);
  }
  if (req.method === "GET" && url.pathname === "/api/state") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify(await readState()));
  }
  if (req.method === "POST" && url.pathname === "/api/run") {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 4096) break;
    }
    let action;
    try {
      action = JSON.parse(body).action;
    } catch {
      action = undefined;
    }
    if (!ACTIONS[action]) {
      res.writeHead(400, { "content-type": "application/json" });
      return res.end(JSON.stringify({ ok: false, error: "unknown action" }));
    }
    audit(`${action} from ${req.socket.remoteAddress}`);
    const result = await runAction(action);
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify(result));
  }
  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: false, error: "not found" }));
});

server.listen(port, bind, () => {
  console.log(`camp panel → http://${bind}:${port}`);
  console.log(`  token    : ${token}`);
  console.log(`  from here: curl -H "Authorization: Bearer $token" http://${bind}:${port}/api/state`);
  if (isLoopback)
    console.log(`  from your laptop: ssh -L ${port}:127.0.0.1:${port} root@<server>`);
  console.log(`  token file: ${tokenFile} (0600) · audit: ${auditFile}`);
});
