#!/usr/bin/env node
/**
 * Drives the load phases against the local origin (127.0.0.1:3000) so the
 * numbers measure this server, not Cloudflare. Prints one JSON per phase plus
 * a resource line after each phase.
 */
import { runPhase, wsPhase, freeMb, sleep } from "./loadtest.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { Agent } from "node:http";

const PORT = Number(process.env.PORT ?? 3000);
const target = {
  proto: "http:",
  host: "127.0.0.1",
  port: PORT,
  agent: new Agent({
    keepAlive: true,
    maxSockets: 10_000,
    maxFreeSockets: 512,
  }),
};

/** RSS of the node process serving the site, in kB. */
function nodeRssKb() {
  try {
    const pids = readdirSync("/proc").filter((p) => /^\d+$/.test(p));
    for (const p of pids) {
      try {
        const cmd = readFileSync(`/proc/${p}/cmdline`, "utf8");
        if (cmd.includes("server.mjs")) {
          const st = readFileSync(`/proc/${p}/status`, "utf8");
          return /VmRSS:\s+(\d+) kB/.exec(st)?.[1] ?? "?";
        }
      } catch {
        /* not this pid */
      }
    }
  } catch {
    /* /proc unavailable */
  }
  return "?";
}

function res() {
  const loadavg = readFileSync("/proc/loadavg", "utf8")
    .split(" ")
    .slice(0, 3)
    .join(" ");
  return { freeMb: freeMb(), loadavg, nodeRssKb: nodeRssKb() };
}

const files = readdirSync(new URL("../build/client/assets", import.meta.url));
const cssFile = files.find((f) => f.endsWith(".css"));
const jsFile =
  files.find((f) => f.startsWith("root-") && f.endsWith(".js")) ??
  files.find((f) => f.endsWith(".js"));

const results = [];

async function phase(name, opts) {
  const r = await runPhase(name, { target, ...opts });
  r.resources = res();
  results.push(r);
  console.log(JSON.stringify(r));
  await sleep(1500); // cool-down so phases don't bleed into each other
  return r;
}

const D = Number(process.env.DUR ?? 12_000);

console.log(JSON.stringify({ phase: "baseline", resources: res() }));

// 1. Static — what Node does for every page view.
await phase("static-css", {
  path: `/assets/${cssFile}`,
  concurrency: 50,
  durationMs: D,
});

await phase("static-js", {
  path: `/assets/${jsFile}`,
  concurrency: 50,
  durationMs: D,
});

// 2. SSR pages — the expensive path (React render + SQLite reads).
for (const c of [10, 25, 50, 100]) {
  await phase(`ssr-home-c${c}`, { path: "/", concurrency: c, durationMs: D });
}

await phase("ssr-login-c50", {
  path: "/login",
  concurrency: 50,
  durationMs: D,
});

// 3. Mixed realistic browsing: page + its assets.
await phase("mixed-c50", {
  paths: ["/", `/assets/${cssFile}`, "/login", `/assets/${jsFile}`],
  concurrency: 50,
  durationMs: D,
});

// 4. A write path: unauthenticated POSTs (Origin guard + rate limiter).
await phase("post-login-c20", {
  path: "/login",
  method: "POST",
  headers: {
    "content-type": "application/json",
    origin: "http://127.0.0.1:3000",
  },
  body: JSON.stringify({ username: "loadtest", password: "wrong-password" }),
  concurrency: 20,
  durationMs: D,
});

// 5. WebSocket: the live board.
for (const n of [25, 100, 300]) {
  const r = await wsPhase(
    `ws-c${n}`,
    `ws://127.0.0.1:${PORT}/api/public/live`,
    n,
    D,
  );
  r.resources = res();
  results.push(r);
  console.log(JSON.stringify(r));
  await sleep(1500);
}

console.log(JSON.stringify({ phase: "done", resources: res() }));
console.log(
  "SUMMARY " +
    JSON.stringify(
      results.map((r) => ({
        p: r.phase,
        rps: r.rps,
        ok: r.okRate,
        p95: r.latencyMs ? r.latencyMs.p95 : r.handshakeMs?.p95,
        p99: r.latencyMs ? r.latencyMs.p99 : r.handshakeMs?.max,
        st: r.statuses,
        free: r.freeMbMin,
        ab: r.aborted,
        open: r.opened,
        failed: r.failed,
      })),
    ),
);
