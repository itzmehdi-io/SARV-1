#!/usr/bin/env node
/**
 * Load generator for camp-attendance.
 *
 * Raw http/https with keep-alive agents so the connection pool behaves like a
 * real browser fleet, plus an optional WebSocket phase. Prints one JSON line
 * per phase so runs can be aggregated. Aborts if free memory drops below
 * SAFE_MB — this box is small and the site under test shares it.
 */
import http from "node:http";
import https from "node:https";
import { performance } from "node:perf_hooks";
import { readFileSync } from "node:fs";

const SAFE_MB = Number(process.env.SAFE_MB ?? 150);

function freeMb() {
  const info = readFileSync("/proc/meminfo", "utf8");
  const avail = /MemAvailable:\s+(\d+) kB/.exec(info);
  return avail ? Math.round(Number(avail[1]) / 1024) : 9999;
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeRequest(target, opts = {}) {
  const lib = target.proto === "https:" ? https : http;
  return new Promise((resolve) => {
    const t0 = performance.now();
    const req = lib.request(
      {
        protocol: target.proto,
        host: target.host,
        port: target.port,
        path: opts.path || "/",
        method: opts.method || "GET",
        headers: {
          "user-agent": "camp-loadtest/1.0",
          accept: "*/*",
          ...(opts.headers || {}),
        },
        agent: target.agent,
      },
      (res) => {
        let bytes = 0;
        res.on("data", (c) => {
          bytes += c.length;
        });
        res.on("end", () =>
          resolve({
            ms: performance.now() - t0,
            status: res.statusCode,
            bytes,
          }),
        );
      },
    );
    req.setTimeout(15_000, () => req.destroy(new Error("timeout")));
    req.on("error", (e) =>
      resolve({ ms: performance.now() - t0, status: 0, error: e.code || "err" }),
    );
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

async function runPhase(name, opts) {
  const target = opts.target;
  const stopAt = Date.now() + opts.durationMs;
  const latencies = [];
  const statusCounts = {};
  const errors = {};
  let bytes = 0;
  let aborted = false;
  let inFlightPeak = 0;
  let inFlight = 0;

  const samples = [];
  const sampler = setInterval(() => {
    samples.push({ t: Date.now(), freeMb: freeMb() });
  }, 1000);

  async function worker() {
    let n = 0;
    while (Date.now() < stopAt && !aborted) {
      if (freeMb() < SAFE_MB) {
        aborted = true;
        break;
      }
      inFlight += 1;
      inFlightPeak = Math.max(inFlightPeak, inFlight);
      const paths = opts.paths;
      const path = paths ? paths[n++ % paths.length] : opts.path || "/";
      const r = await makeRequest(target, { ...opts, path });
      inFlight -= 1;
      latencies.push(r.ms);
      bytes += r.bytes || 0;
      const key = r.status === 0 ? `ERR:${r.error}` : String(r.status);
      statusCounts[key] = (statusCounts[key] || 0) + 1;
      if (r.status === 0) errors[key] = (errors[key] || 0) + 1;
      if (opts.thinkMs) await sleep(opts.thinkMs);
    }
  }

  const t0 = Date.now();
  await Promise.all(
    Array.from({ length: opts.concurrency }, () => worker()),
  );
  const elapsedSec = (Date.now() - t0) / 1000;
  clearInterval(sampler);

  latencies.sort((a, b) => a - b);
  const ok = Object.entries(statusCounts)
    .filter(([k]) => k.startsWith("2") || k.startsWith("3"))
    .reduce((n, [, v]) => n + v, 0);
  const total = latencies.length;

  return {
    phase: name,
    concurrency: opts.concurrency,
    durationSec: +elapsedSec.toFixed(1),
    requests: total,
    rps: +(total / elapsedSec).toFixed(1),
    okRate: total ? +((ok / total) * 100).toFixed(2) : 0,
    statuses: statusCounts,
    latencyMs: {
      p50: +pct(latencies, 50).toFixed(1),
      p90: +pct(latencies, 90).toFixed(1),
      p95: +pct(latencies, 95).toFixed(1),
      p99: +pct(latencies, 99).toFixed(1),
      max: +(latencies[latencies.length - 1] || 0).toFixed(1),
    },
    inFlightPeak,
    mbPerSec: +(bytes / 1024 / 1024 / elapsedSec).toFixed(2),
    freeMbMin: samples.length ? Math.min(...samples.map((s) => s.freeMb)) : freeMb(),
    aborted,
  };
}

/** Open N sockets, keep them open, count snapshots received. */
async function wsPhase(name, url, connCount, durationMs) {
  const { WebSocket } = await import("ws").catch(() => ({ WebSocket: globalThis.WebSocket }));
  const sockets = [];
  let opened = 0;
  let failed = 0;
  let messages = 0;
  let bytes = 0;
  const latencies = [];
  const stopAt = Date.now() + durationMs;

  const openOne = () =>
    new Promise((resolve) => {
      const t0 = performance.now();
      let ws;
      try {
        // The server refuses a handshake with no usable Origin and checks it
        // against PUBLIC_ORIGIN, so a harness that omits it (or sends the
        // loopback origin) gets a 403 and would measure our own omission
        // instead of the server's capacity. Browsers always send the right
        // one; this is how the harness does the same.
        ws = new WebSocket(url, {
          origin: process.env.WS_ORIGIN || process.env.PUBLIC_ORIGIN || "https://camp.example.com",
        });
      } catch {
        failed += 1;
        return resolve();
      }
      const timer = setTimeout(() => {
        try {
          ws.terminate();
        } catch {}
        failed += 1;
        resolve();
      }, 8000);
      ws.on("open", () => {
        clearTimeout(timer);
        opened += 1;
        latencies.push(performance.now() - t0);
        sockets.push(ws);
        resolve();
      });
      ws.on("message", (d) => {
        messages += 1;
        bytes += d.length ?? 0;
      });
      ws.on("error", () => {
        clearTimeout(timer);
        if (!sockets.includes(ws)) failed += 1;
        resolve();
      });
      ws.on("close", () => {
        const i = sockets.indexOf(ws);
        if (i >= 0) sockets.splice(i, 1);
      });
    });

  // Open in waves so we can watch memory climb.
  const wave = 25;
  for (let i = 0; i < connCount; i += wave) {
    if (freeMb() < SAFE_MB) break;
    await Promise.all(
      Array.from({ length: Math.min(wave, connCount - i) }, () => openOne()),
    );
    await sleep(50);
  }
  const openMs = Date.now();

  const samples = [];
  const sampler = setInterval(() => {
    samples.push(freeMb());
    if (freeMb() < SAFE_MB) stopAtForce = true;
  }, 1000);
  let stopAtForce = false;

  while (Date.now() < stopAt && !stopAtForce) await sleep(250);
  clearInterval(sampler);

  const alive = sockets.length;
  for (const ws of sockets) {
    try {
      ws.close();
    } catch {}
  }
  await sleep(300);
  latencies.sort((a, b) => a - b);

  return {
    phase: name,
    requested: connCount,
    opened,
    failed,
    stillOpenAtEnd: alive,
    handshakeMs: {
      p50: +pct(latencies, 50).toFixed(1),
      p95: +pct(latencies, 95).toFixed(1),
      max: +(latencies[latencies.length - 1] || 0).toFixed(1),
    },
    messagesReceived: messages,
    msgPerSec: +(
      messages /
      Math.max(0.001, (Date.now() - openMs) / 1000)
    ).toFixed(1),
    mbTotal: +(bytes / 1024 / 1024).toFixed(2),
    freeMbMin: samples.length ? Math.min(...samples) : freeMb(),
    aborted: stopAtForce,
  };
}

export { makeRequest, runPhase, wsPhase, freeMb, sleep };
