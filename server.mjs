import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { createRequestHandler } from "react-router";

/**
 * Self-hosted entry point for the camp attendance app.
 *
 * This replaces `workers/app.ts`: the React Router build is a plain ESM module
 * now, so the same request handler that ran on Cloudflare runs here, with
 * three differences —
 *   1. static assets are read from disk instead of the Workers asset binding,
 *   2. the security headers Cloudflare set for us are set here,
 *   3. `X-Forwarded-Proto` decides whether a cookie may be `Secure`, and
 *      `X-Forwarded-For` is what the app logs as the client address.
 */

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const CLIENT_DIR = resolve(ROOT, "build", "client");
const HOST = process.env.HOST ?? "0.0.0.0";
const PORT = Number(process.env.PORT ?? 3000);
const MODE = process.env.NODE_ENV === "development" ? "development" : "production";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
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

/** Same headers `workers/app.ts` set, minus the ones only Workers knows about. */
function applySecurityHeaders(headers, pathname, isHttps) {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=()",
  );
  if (isHttps) {
    headers.set(
      "Strict-Transport-Security",
      "max-age=15552000; includeSubDomains",
    );
  }
  // Authenticated pages and the card-token page must never be stored by a
  // shared cache or restored from the back/forward cache after logout.
  if (/^\/(admin|me|pass)(\/|$)/.test(pathname)) {
    headers.set("Cache-Control", "no-store");
  }
}

/** Reads a request body as a web stream React Router can consume. */
function bodyOf(req) {
  if (req.method === "GET" || req.method === "HEAD") return undefined;
  return Readable.toWeb(req);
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
  // Without a proxy in front, give the app a client address to log; behind
  // nginx the header is already there and we must not invent a second one.
  if (!headers.has("X-Forwarded-For") && req.socket.remoteAddress) {
    headers.set("X-Forwarded-For", req.socket.remoteAddress);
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

  const type = MIME[extname(file).toLowerCase()] ?? "application/octet-stream";
  const immutable = /^\/assets\//.test(pathname);
  const headers = {
    "Content-Type": type,
    "Content-Length": String(info.size),
    "Cache-Control": immutable
      ? "public, max-age=31536000, immutable"
      : "public, max-age=300",
    "X-Content-Type-Options": "nosniff",
  };

  if (req.method === "HEAD") {
    res.writeHead(200, headers);
    res.end();
    return true;
  }

  res.writeHead(200, headers);
  await new Promise((done) => {
    const stream = createReadStream(file);
    stream.on("error", () => res.destroy());
    stream.on("end", done);
    stream.pipe(res);
  });
  return true;
}

async function handleUpgrade(req, res) {
  // Phase 2 attaches the live-board hub here; until then answer the way the
  // route does so the client starts polling instead of hanging.
  res.writeHead(426, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    Connection: "close",
  });
  res.end(
    JSON.stringify({
      ok: false,
      error: "اتصال WebSocket در دسترس نیست.",
    }),
  );
  req.destroy();
}

const server = createServer(async (req, res) => {
  try {
    const forwardedProto = String(req.headers["x-forwarded-proto"] ?? "")
      .split(",")[0]
      .trim();
    const isHttps =
      forwardedProto === "https" ||
      (!forwardedProto && req.socket.encrypted === true);
    const host = req.headers.host ?? `localhost:${PORT}`;
    const url = new URL(req.url ?? "/", `${isHttps ? "https" : "http"}://${host}`);
    const pathname = url.pathname;

    if (
      String(req.headers.upgrade ?? "").toLowerCase() === "websocket" &&
      pathname === "/api/public/live"
    ) {
      await handleUpgrade(req, res);
      return;
    }

    if (await serveStatic(req, res, pathname)) return;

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
      await new Promise((done) => {
        const stream = Readable.fromWeb(response.body);
        stream.on("error", () => res.destroy());
        res.on("close", () => stream.destroy());
        stream.on("end", done);
        stream.pipe(res);
      });
    } else {
      res.end();
    }
  } catch (error) {
    console.error("request failed", error);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    }
    res.end("Internal Server Error");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`camp-attendance listening on http://${HOST}:${PORT}`);
});
