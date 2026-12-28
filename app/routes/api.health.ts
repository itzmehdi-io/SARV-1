import { env } from "~/.server/env";

/**
 * Lightweight liveness probe for `sarv status`, the alert script and external
 * uptime monitors. It only proves the Node process can answer and reach
 * SQLite; it exposes no settings or member data.
 */
function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function loader({ request }: { request: Request }): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return json({ ok: false, error: "متد نامعتبر است." }, 405);
  }
  try {
    const row = await env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
    if (!row || row.ok !== 1) throw new Error("database probe failed");
    return json(
      {
        ok: true,
        status: "ok",
        time: new Date().toISOString(),
        uptime: Math.round(process.uptime()),
      },
      200,
    );
  } catch (error) {
    console.error("health probe failed", error);
    return json({ ok: false, status: "error" }, 503);
  }
}

export async function action(): Promise<Response> {
  return json({ ok: false, error: "متد نامعتبر است." }, 405);
}
