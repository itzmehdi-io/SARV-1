import { consumeRateLimit } from "~/.server/realtime/rate-limit";
import { clientIp } from "~/.server/session";

/**
 * Public live attendance board endpoint.
 *
 * On Workers an upgrade was handed to `LiveAttendanceDO`, which accepted the
 * socket and streamed snapshot/upsert/remove/reset messages. Self-hosted, the
 * Node server intercepts `/api/public/live` upgrades and serves them from the
 * hub, so this loader only ever sees a client that asked for the wrong thing —
 * and answers the same way the Cloudflare route did (426 + JSON). The client
 * hook reads that and falls back to polling, which is why the board keeps
 * updating either way.
 */
export async function loader({ request }: { request: Request }) {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return Response.json(
      { ok: false, error: "این مسیر فقط برای اتصال WebSocket است." },
      { status: 426, headers: { "Cache-Control": "no-store" } },
    );
  }

  const ip = clientIp(request);
  const limit = await consumeRateLimit(`public:live:${ip}`, 60, 60_000);
  if (!limit.allowed) {
    return Response.json(
      { ok: false, error: "تعداد اتصال‌ها زیاد است." },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)),
        },
      },
    );
  }

  return Response.json(
    { ok: false, error: "اتصال WebSocket در دسترس نیست." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
