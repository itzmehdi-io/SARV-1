import { DurableObject } from "cloudflare:workers";
import {
  localDateString,
  nextLocalMidnightUtc,
} from "~/shared/date";
import type { LiveEvent, LiveServerMessage } from "~/shared/types";
import { getSettings } from "../services/settings";
import { loadPublicRows } from "../services/attendance";

const DATE_KEY = "live_date";

export class LiveAttendanceDO extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return Response.json(await this.snapshot(), {
        headers: { "Cache-Control": "no-store" },
      });
    }

    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].send(JSON.stringify(await this.snapshot()));
    await this.ensureAlarm();

    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private async snapshot(): Promise<LiveServerMessage> {
    const settings = await getSettings(true);
    const date = localDateString(new Date(), settings.timezone);
    const rows = await loadPublicRows(date);
    await this.ctx.storage.put(DATE_KEY, date);
    return {
      type: "snapshot",
      date,
      timeZone: settings.timezone,
      rows,
    };
  }

  async publish(event: LiveEvent): Promise<void> {
    try {
      const currentDate = await this.ctx.storage.get<string>(DATE_KEY);
      if (!currentDate || currentDate !== event.date) {
        this.broadcast(await this.snapshot());
        return;
      }
      if (event.kind === "upsert") {
        this.broadcast({
          type: "upsert",
          date: event.date,
          row: event.row,
        });
      } else {
        this.broadcast({
          type: "remove",
          date: event.date,
          ref: event.ref,
        });
      }
    } catch (error) {
      // A failed incremental publish must not leave every open board stale:
      // fall back to a full snapshot on the next successful attempt.
      console.error("live publish failed, sending snapshot", error);
      try {
        this.broadcast(await this.snapshot());
      } catch (snapshotError) {
        console.error("live snapshot recovery failed", snapshotError);
      }
    }
  }

  async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    if (typeof message !== "string") return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(message);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object") return;
    const type = (parsed as { type?: string }).type;
    if (type === "ping") {
      this.safeSend(ws, JSON.stringify({ type: "pong" }));
    } else if (type === "resync") {
      this.safeSend(ws, JSON.stringify(await this.snapshot()));
    }
  }

  async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
  ): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // already closed
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close(1011, "error");
    } catch {
      // already closed
    }
  }

  async alarm(): Promise<void> {
    const settings = await getSettings(true);
    const date = localDateString(new Date(), settings.timezone);
    await this.ctx.storage.put(DATE_KEY, date);
    this.broadcast({
      type: "reset",
      date,
      timeZone: settings.timezone,
    });
    await this.ensureAlarm();
  }

  private async ensureAlarm(): Promise<void> {
    const settings = await getSettings(true);
    const target = nextLocalMidnightUtc(settings.timezone) + 2000;
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current < Date.now() - 60_000) {
      await this.ctx.storage.setAlarm(target);
    }
  }

  private broadcast(message: LiveServerMessage): void {
    const payload = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) {
      this.safeSend(socket, payload);
    }
  }

  private safeSend(socket: WebSocket, payload: string): void {
    try {
      socket.send(payload);
    } catch {
      try {
        socket.close(1011, "send failed");
      } catch {
        // ignore
      }
    }
  }
}
