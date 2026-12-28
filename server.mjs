import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { isIP } from "node:net";
import { extname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createRequestHandler } from "react-router";
import { WebSocketServer } from "ws";

/**
 * Self-hosted entry point for the camp attendance app.
 *
 * nginx terminates TLS and is the single public entry point; Node listens
 * on loopback behind it. The site may optionally sit behind the Cloudflare
 * CDN (browser -> Cloudflare -> nginx -> Node; never Workers): nginx's
 * real-IP module then resolves the true visitor address before proxying
 * (deploy/nginx-cloudflare-realip.conf), so this file's contract is the
 * same in both modes and it remains the trust boundary for client-address
 * headers — see `forwardHeaders` below.
 */

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const CLIENT_DIR = resolve(ROOT, "build", "client");
// Loopback by default: nginx is the only public entry point. Set HOST
// explicitly only for local development on a LAN.
const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 3000);
const MODE = process.env.NODE_ENV === "development" ? "development" : "production";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xlsx":
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

const build = await import("./build/server/index.js");
const handleRequest = createRequestHandler(build, MODE);

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' blob: ws: wss:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const STATIC_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

/** Whether the browser-facing connection is HTTPS. */
function requestIsHttps(req) {
  const forwardedProto = isLoopback(req.socket.remoteAddress)
    ? String(req.headers["x-forwarded-proto"] ?? "")
        .split(",")[0]
        .trim()
        .toLowerCase()
    : "";
  return (
    forwardedProto === "https" ||
    (!forwardedProto && req.socket.encrypted === true)
  );
}

/** Security headers applied to every dynamic response. */
function applySecurityHeaders(headers, pathname, isHttps) {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  // The web card scanner needs `getUserMedia`; every other page keeps the
  // camera fully blocked. Microphone, location and payment stay off everywhere.
  const camera = /^\/admin\/scan\/?$/.test(pathname)
    ? "camera=(self)"
    : "camera=()";
  headers.set(
    "Permissions-Policy",
    `${camera}, microphone=(), geolocation=(), payment=()`,
  );
  // The document entry sets a stricter nonce-based CSP. Only supply the
  // fallback policy when the app did not already choose one (API/redirect
  // responses), so a proxy cannot accidentally replace the nonce header.
  if (!headers.has("Content-Security-Policy")) {
    headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
  }
  headers.set("X-Permitted-Cross-Domain-Policies", "none");
  if (isHttps) {
    headers.set(
      "Strict-Transport-Security",
      "max-age=15552000; includeSubDomains",
    );
  }
  // Authenticated pages, card-token pages, API responses and React Router's
  // `.data` fetches must never be stored by a shared cache or restored from
  // the back/forward cache after logout.
  if (
    /^\/(admin|me|pass|apply|log|login|register|logout)(\/|$)/.test(pathname) ||
    pathname.startsWith("/api/") ||
    pathname.endsWith(".data")
  ) {
    headers.set("Cache-Control", "no-store");
  }
}

const MAX_BODY_BYTES = 8 * 1024 * 1024;

class PayloadTooLargeError extends Error {
  constructor() {
    super("request body too large");
    this.code = "PAYLOAD_TOO_LARGE";
  }
}

function isPayloadTooLarge(error) {
  if (!error) return false;
  if (error instanceof PayloadTooLargeError) return true;
  if (error.code === "PAYLOAD_TOO_LARGE") return true;
  if (error.cause) return isPayloadTooLarge(error.cause);
  return false;
}

/** Reads a request body as a web stream React Router can consume. */
function bodyOf(req) {
  if (req.method === "GET" || req.method === "HEAD") return undefined;
  let seen = 0;
  const limited = new Readable({
    read() {},
  });
  req.on("data", (chunk) => {
    seen += chunk.length;
    if (seen > MAX_BODY_BYTES) {
      // Stop feeding the app and let the request handler answer 413; draining
      // the remaining bytes avoids resetting the socket before the response
      // is flushed.
      if (!limited.destroyed) limited.destroy(new PayloadTooLargeError());
      req.resume();
      return;
    }
    if (!limited.destroyed) limited.push(chunk);
  });
  req.on("end", () => {
    if (!limited.destroyed) limited.push(null);
  });
  req.on("error", (error) => {
    if (!limited.destroyed) limited.destroy(error);
  });
  return Readable.toWeb(limited);
}

function bareAddress(address) {
  if (!address) return null;
  return address.startsWith("::ffff:") ? address.slice(7) : address;
}

/** Only the local reverse proxy (nginx) is allowed to supply client headers. */
function isLoopback(address) {
  const ip = bareAddress(address);
  return Boolean(ip && (ip === "::1" || ip.startsWith("127.")));
}

/**
 * Headers a client can use to claim a different address/protocol. nginx
 * replaces X-Forwarded-For/X-Real-IP/X-Forwarded-Proto with its own values
 * and clears the rest (deploy/nginx-rendan.conf); this normalisation is the
 * second line of defence so a misconfigured or bypassed nginx cannot turn
 * them into a spoofing vector for the audit log, rate limiter or WebSocket
 * authorize step.
 */
const SPOOFABLE_HEADERS = [
  "cf-connecting-ip",
  "forwarded",
  "x-forwarded-host",
  "x-forwarded-port",
  "x-original-forwarded-for",
  "true-client-ip",
  "x-client-ip",
];

/**
 * The client address for this request.
 *
 * - Peer is loopback (nginx): trust the LAST X-Forwarded-For entry — nginx
 *   replaces the header with `$remote_addr`, so normally it is the only
 *   entry; if a chain arrives, earlier entries are client-supplied.
 * - Peer is anything else (direct-to-Node): ignore forwarding headers
 *   entirely and use the socket address.
 * - Missing/invalid values fall back to the socket address.
 */
function resolveClientIp(req) {
  const peer = bareAddress(req.socket.remoteAddress);
  if (isLoopback(req.socket.remoteAddress)) {
    const raw = req.headers["x-forwarded-for"];
    const value = Array.isArray(raw) ? raw.join(",") : raw;
    if (value) {
      const entries = value.split(",").map((entry) => bareAddress(entry.trim()));
      const last = entries[entries.length - 1];
      if (last && isIP(last)) return last;
    }
  }
  return peer && isIP(peer) ? peer : null;
}

function forwardHeaders(req) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else {
      headers.set(name, value);
    }
  }
  for (const name of SPOOFABLE_HEADERS) headers.delete(name);

  const clientIp = resolveClientIp(req);
  if (clientIp) {
    headers.set("X-Forwarded-For", clientIp);
    headers.set("X-Real-IP", clientIp);
  } else {
    headers.delete("X-Forwarded-For");
    headers.delete("X-Real-IP");
  }

  // Protocol is only trusted from nginx on loopback, and only as http/https.
  const proto = isLoopback(req.socket.remoteAddress)
    ? String(req.headers["x-forwarded-proto"] ?? "")
        .split(",")[0]
        .trim()
        .toLowerCase()
    : "";
  if (proto === "https" || proto === "http") {
    headers.set("X-Forwarded-Proto", proto);
  } else {
    headers.delete("X-Forwarded-Proto");
  }
  return headers;
}

async function serveStatic(req, res, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  const file = resolve(CLIENT_DIR, `.${decoded}`);
  // `resolve` collapses `..`; a path that escapes the client dir is not ours.
  if (file !== CLIENT_DIR && !file.startsWith(CLIENT_DIR + sep)) return false;

  let info;
  try {
    info = await stat(file);
  } catch {
    return false;
  }
  if (!info.isFile()) return false;

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, {
      Allow: "GET, HEAD",
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Length": "18",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    });
    res.end("Method Not Allowed");
    return true;
  }

  const type = MIME[extname(file).toLowerCase()] ?? "application/octet-stream";
  const immutable = /^\/assets\//.test(pathname);
  // The service worker script must always be revalidated so clients pick up
  // new versions promptly instead of running a five-minute-old worker.
  const noCache = pathname === "/sw.js";
  const headers = {
    "Content-Type": type,
    "Content-Length": String(info.size),
    "Cache-Control": immutable
      ? "public, max-age=31536000, immutable"
      : noCache
        ? "no-cache"
        : "public, max-age=300",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Permissions-Policy":
      "camera=(), microphone=(), geolocation=(), payment=()",
    "Content-Security-Policy": STATIC_CSP,
    "X-Permitted-Cross-Domain-Policies": "none",
  };
  if (requestIsHttps(req)) {
    headers["Strict-Transport-Security"] =
      "max-age=15552000; includeSubDomains";
  }

  if (req.method === "HEAD") {
    res.writeHead(200, headers);
    res.end();
    return true;
  }

  res.writeHead(200, headers);
  try {
    await pipeline(createReadStream(file), res);
  } catch {
    // The client went away mid-download; the response is already aborted.
    if (!res.destroyed) res.destroy();
  }
  return true;
}

/** HTTP reason phrases Node will not fill in for a hand-written response. */
const REASON = {
  400: "Bad Request",
  403: "Forbidden",
  404: "Not Found",
  429: "Too Many Requests",
  500: "Internal Server Error",
  503: "Service Unavailable",
};

function rejectUpgrade(socket, status, extraHeaders, payload) {
  const body = JSON.stringify(payload);
  const lines = [
    `HTTP/1.1 ${status} ${REASON[status] ?? "Error"}`,
    "Connection: close",
    "Content-Type: application/json; charset=utf-8",
    `Content-Length: ${Buffer.byteLength(body)}`,
    "Cache-Control: no-store",
  ];
  for (const [name, value] of Object.entries(extraHeaders ?? {})) {
    lines.push(`${name}: ${value}`);
  }
  socket.end(`${lines.join("\r\n")}\r\n\r\n${body}`);
}

function headerOf(req, name) {
  const value = req.headers[name];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** Same resolution as the app path, for the WebSocket authorize step. */
function clientIpOf(req) {
  return resolveClientIp(req) ?? "local";
}

/**
 * Accepts `/api/public/live` upgrades and hands the socket to the live hub.
 * The hub lives inside the React Router bundle (it needs the database and the
 * settings table), so it reaches it through the state the bundle installs on
 * `globalThis` — one process, no shared import between this file and the app.
 */
async function handleUpgrade(req, socket, head) {
  const host = headerOf(req, "host") ?? `localhost:${PORT}`;
  let pathname;
  try {
    pathname = new URL(req.url ?? "/", `http://${host}`).pathname;
  } catch {
    rejectUpgrade(socket, 400, {}, { ok: false, error: "Bad request." });
    return;
  }

  if (pathname !== "/api/public/live") {
    rejectUpgrade(socket, 404, {}, { ok: false, error: "Not found." });
    return;
  }

  // `state()` stores `{ hub, bridge }`; the Node side only ever needs the
  // bridge, and never imports the app to get it.
  const bridge = globalThis.__campLiveState?.bridge;
  if (!bridge) {
    // The server bundle has not installed the hub; the client falls back to
    // polling `/api/public/attendance` as soon as this socket closes.
    rejectUpgrade(socket, 503, {}, {
      ok: false,
      error: "اتصال WebSocket در دسترس نیست.",
    });
    return;
  }

  let verdict;
  try {
    verdict = await bridge.authorize({
      origin: headerOf(req, "origin"),
      host: headerOf(req, "host"),
      ip: clientIpOf(req),
    });
  } catch (error) {
    console.error("live authorize failed", error);
    rejectUpgrade(socket, 500, {}, { ok: false, error: "Internal error." });
    return;
  }

  if (!verdict.ok) {
    const extra = verdict.retryAfterSeconds
      ? { "Retry-After": String(verdict.retryAfterSeconds) }
      : {};
    rejectUpgrade(socket, verdict.status, extra, {
      ok: false,
      error: verdict.message,
    });
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.on("error", () => {
      // The close handler unregisters the socket; nothing else to do.
    });
    const ip = clientIpOf(req);
    bridge.attach({
      send: (payload) => {
        if (ws.readyState === ws.OPEN) ws.send(payload);
      },
      bufferedAmount: () => ws.bufferedAmount,
      close: (code, reason) => {
        try {
          ws.close(code, reason);
        } catch {
          // already closed
        }
      },
      onMessage: (handler) => {
        ws.on("message", (data, isBinary) => {
          if (!isBinary) handler(String(data));
        });
      },
      onClose: (handler) => {
        ws.on("close", () => handler());
      },
    }, ip);
  });
}

const server = createServer(async (req, res) => {
  let pathname = "/";
  try {
    const isHttps = requestIsHttps(req);
    let host = req.headers.host;
    if (!host) {
      host = `localhost:${PORT}`;
    } else if (!/^[A-Za-z0-9.\-:[\]]+$/.test(host)) {
      res.writeHead(400, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end("Bad Request");
      return;
    }
    let url;
    try {
      url = new URL(req.url ?? "/", `${isHttps ? "https" : "http"}://${host}`);
    } catch {
      res.writeHead(400, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end("Bad Request");
      return;
    }
    pathname = url.pathname;

    // Upgrades never reach this handler: registering `server.on("upgrade")`
    // below routes them there instead, so `/api/public/live` is handled by
    // the hub and this path only serves documents and assets.

    if (await serveStatic(req, res, pathname)) return;

    const contentLength = Number(req.headers["content-length"] ?? 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      res.writeHead(413, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        Connection: "close",
        "X-Content-Type-Options": "nosniff",
      });
      res.end("Payload Too Large");
      // Drain what the client is still sending so closing the connection does
      // not reset it before the 413 response is read.
      req.resume();
      return;
    }

    const request = new Request(url, {
      method: req.method,
      headers: forwardHeaders(req),
      body: bodyOf(req),
      ...(req.method === "GET" || req.method === "HEAD"
        ? {}
        : { duplex: "half" }),
    });

    const response = await handleRequest(request);

    const headers = new Headers(response.headers);
    const cookies =
      typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
    headers.delete("set-cookie");
    applySecurityHeaders(headers, pathname, isHttps);

    const raw = [];
    for (const [name, value] of headers) raw.push([name, value]);
    for (const cookie of cookies) raw.push(["set-cookie", cookie]);

    res.writeHead(response.status, response.statusText || "", raw);

    if (response.body && req.method !== "HEAD") {
      // `pipeline` destroys the source when the client aborts and tears down
      // the response when the source errors, so neither side leaks a handle.
      try {
        await pipeline(Readable.fromWeb(response.body), res);
      } catch {
        if (!res.destroyed) res.destroy();
      }
    } else {
      // Drain an unread request body so keep-alive connections stay reusable.
      if (response.body) {
        try {
          await response.body.cancel();
        } catch {
          // ignore
        }
      }
      res.end();
    }
  } catch (error) {
    if (isPayloadTooLarge(error)) {
      if (!res.headersSent) {
        res.writeHead(413, {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          Connection: "close",
          "X-Content-Type-Options": "nosniff",
        });
      }
      res.end("Payload Too Large");
      return;
    }
    console.error("request failed", error);
    if (res.destroyed) return;
    if (!res.headersSent) {
      res.writeHead(500, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      });
    }
    res.end("Internal Server Error");
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

server.on("upgrade", (req, socket, head) => {
  // A socket error (for example the client closing mid-handshake) must not
  // crash the process with an unhandled 'error' event.
  socket.on("error", () => {
    if (!socket.destroyed) socket.destroy();
  });
  void handleUpgrade(req, socket, head).catch((error) => {
    console.error("upgrade failed", error);
    if (!socket.destroyed) socket.destroy();
  });
});

server.listen(PORT, HOST, () => {
  console.log(`camp-attendance listening on http://${HOST}:${PORT}`);
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`received ${signal}; shutting down`);
  // The hub lives in the app bundle; tell it to close browser sockets so the
  // server has nothing left to wait for.
  try {
    globalThis.__campLiveState?.hub?.closeAll(1001, "server shutting down");
  } catch (error) {
    console.error("live hub shutdown failed", error);
  }
  for (const client of wss.clients) {
    try {
      client.close(1001, "server shutting down");
    } catch {
      // already closed
    }
  }
  server.close(() => {
    process.exit(0);
  });
  server.closeIdleConnections?.();
  const force = setTimeout(() => {
    server.closeAllConnections?.();
    process.exit(1);
  }, 10_000);
  force.unref?.();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
