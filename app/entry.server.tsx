import { randomBytes } from "node:crypto";

import { installLiveBridge } from "~/.server/realtime/hub";
import type { EntryContext } from "react-router";
import { ServerRouter } from "react-router";
import { isbot } from "isbot";
import { renderToReadableStream } from "react-dom/server";

// Runs once when the server bundle is loaded, before the first request:
// `server.mjs` reaches the live-board hub through this bridge to accept
// WebSocket upgrades, and `publishLive` gets pointed to the same hub.
installLiveBridge();

/**
 * Content-Security-Policy for the document response.
 *
 * React Router streams several inline scripts (the hydration payload and the
 * stream controller), so a blanket `script-src 'unsafe-inline'` would buy
 * almost nothing. Instead every request gets a fresh nonce that is handed to
 * `ServerRouter` and stamped onto every `<script>` on the way out, so only
 * scripts this response wrote can run — an injected tag has neither the nonce
 * nor an origin we trust. No `'strict-dynamic'`: it would let any script that
 * does run pull in arbitrary origins, and everything this app loads is
 * same-origin anyway (`'self'` covers the hashed bundles and the module
 * imports inside them).
 *
 * `style-src` keeps `'unsafe-inline'`: React sets `style` attributes directly,
 * and Tailwind ships as a real stylesheet, so there is nothing to gain there.
 */
function contentSecurityPolicy(nonce: string, isHttps: boolean): string {
  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    // blob: is needed to decode locally selected image files (HEIC fallback)
    // and export/download blobs without sending them to another origin.
    "connect-src 'self' blob:",
  ];
  // Only secure pages should ask the browser to upgrade subresources. On a
  // plain-HTTP dev/LAN origin (e.g. http://192.168.x.x:5173) this directive
  // rewrites every stylesheet/script/font request to https:// and the page
  // renders unstyled because the dev server only speaks HTTP.
  if (isHttps) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

const SCRIPT_OPEN = "<script";
const SCRIPT_CLOSE = "</script>";

/** Length of the longest suffix of `s` that is a prefix of `<script`. */
function splitTagHold(s: string): number {
  for (let k = Math.min(s.length, SCRIPT_OPEN.length - 1); k > 0; k--) {
    if (s.endsWith(SCRIPT_OPEN.slice(0, k))) return k;
  }
  return 0;
}

/**
 * Stamp `nonce` on every `<script>` open tag in the streamed document.
 *
 * React Router's `ServerRouter` only forwards the nonce it is given to the
 * stream-transfer scripts; the hydration scripts that `<Scripts />` and
 * `<ScrollRestoration />` emit in our root layout come out bare, and the
 * browser blocks them, which kills hydration entirely. Rather than reach into
 * router internals, the document is rewritten on its way out — a small state
 * machine so a `<script` split across two chunks is still recognised, and so
 * nothing inside script *content* is ever touched.
 */
function stampNonce(
  html: ReadableStream<Uint8Array>,
  nonce: string,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let carry = "";
  let insideScript = false;

  return html.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        let data = carry + decoder.decode(chunk, { stream: true });
        carry = "";
        let out = "";
        let pos = 0;

        while (pos < data.length) {
          if (insideScript) {
            const end = data.indexOf(SCRIPT_CLOSE, pos);
            if (end === -1) {
              out += data.slice(pos);
              pos = data.length;
              break;
            }
            out += data.slice(pos, end + SCRIPT_CLOSE.length);
            pos = end + SCRIPT_CLOSE.length;
            insideScript = false;
            continue;
          }

          const start = data.indexOf(SCRIPT_OPEN, pos);
          if (start === -1) {
            const hold = splitTagHold(data.slice(pos));
            out += data.slice(pos, data.length - hold);
            carry = data.slice(data.length - hold);
            pos = data.length;
            break;
          }

          const gt = data.indexOf(">", start);
          if (gt === -1) {
            out += data.slice(pos, start);
            carry = data.slice(start);
            pos = data.length;
            break;
          }

          const tag = data.slice(start, gt + 1);
          out +=
            data.slice(pos, start) +
            (/\bnonce\s*=/.test(tag)
              ? tag
              : `${tag.slice(0, 7)} nonce="${nonce}"${tag.slice(7)}`);
          pos = gt + 1;
          insideScript = true;
        }

        if (out) controller.enqueue(encoder.encode(out));
      },
      flush(controller) {
        const tail = carry + decoder.decode();
        if (tail) controller.enqueue(encoder.encode(tail));
      },
    }),
  );
}

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
) {
  let shellRendered = false;
  const userAgent = request.headers.get("user-agent");
  const nonce = randomBytes(16).toString("base64");

  const body = await renderToReadableStream(
    <ServerRouter context={routerContext} url={request.url} nonce={nonce} />,
    {
      onError(error: unknown) {
        responseStatusCode = 500;
        if (shellRendered) {
          console.error(error);
        }
      },
    },
  );
  shellRendered = true;

  if ((userAgent && isbot(userAgent)) || routerContext.isSpaMode) {
    await body.allReady;
  }

  responseHeaders.set("Content-Type", "text/html; charset=utf-8");
  responseHeaders.set(
    "Content-Security-Policy",
    contentSecurityPolicy(nonce, request.url.startsWith("https://")),
  );
  return new Response(stampNonce(body, nonce), {
    headers: responseHeaders,
    status: responseStatusCode,
  });
}
