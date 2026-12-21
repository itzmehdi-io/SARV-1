import { useEffect, useRef, useState } from "react";
import { compareSortKeys } from "~/shared/persian";
import type { LiveServerMessage, PublicAttendanceRow } from "~/shared/types";

type Status = "connecting" | "live" | "offline";

const PING_INTERVAL_MS = 30_000;
const PONG_TIMEOUT_MS = 10_000;
const HEALTH_CHECK_MS = 5_000;
/** Only a socket that survived this long resets the exponential backoff. */
const STABLE_CONNECTION_MS = 30_000;
const MAX_RECONNECT_DELAY_MS = 30_000;
const FALLBACK_POLL_MS = 15_000;

function sortRows(rows: PublicAttendanceRow[]): PublicAttendanceRow[] {
  return [...rows].sort((a, b) => {
    const byName = compareSortKeys(a.sortKey, b.sortKey);
    return byName !== 0 ? byName : a.seatNo - b.seatNo;
  });
}

type SnapshotPayload = {
  ok?: boolean;
  date?: string;
  timeZone?: string;
  rows?: PublicAttendanceRow[];
};

export function useLiveAttendance(initial: {
  date: string;
  timeZone: string;
  rows: PublicAttendanceRow[];
}) {
  const [rows, setRows] = useState<PublicAttendanceRow[]>(() =>
    sortRows(initial.rows),
  );
  const [date, setDate] = useState(initial.date);
  const [timeZone, setTimeZone] = useState(initial.timeZone);
  const [status, setStatus] = useState<Status>("connecting");
  // نسخه‌ی همیشه به‌روز تاریخ، چون هندلر سوکت فقط یک بار ساخته می‌شود.
  const dateRef = useRef(initial.date);

  useEffect(() => {
    if (typeof window === "undefined" || !("WebSocket" in window)) return;

    let socket: WebSocket | null = null;
    let closed = false;
    let retry = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    let healthTimer: ReturnType<typeof setInterval> | undefined;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let stableTimer: ReturnType<typeof setTimeout> | undefined;
    let pollInFlight = false;
    let pingSentAt = 0;
    let lastPongAt = 0;

    const applySnapshot = (payload: {
      date: string;
      timeZone: string;
      rows: PublicAttendanceRow[];
    }) => {
      setRows(sortRows(payload.rows));
      dateRef.current = payload.date;
      setDate(payload.date);
      setTimeZone(payload.timeZone);
    };

    const stopPing = () => {
      if (pingTimer !== undefined) clearInterval(pingTimer);
      if (healthTimer !== undefined) clearInterval(healthTimer);
      pingTimer = undefined;
      healthTimer = undefined;
      pingSentAt = 0;
    };

    const stopStableTimer = () => {
      if (stableTimer !== undefined) clearTimeout(stableTimer);
      stableTimer = undefined;
    };

    const stopReconnectTimer = () => {
      if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
    };

    const stopPolling = () => {
      if (pollTimer !== undefined) clearInterval(pollTimer);
      pollTimer = undefined;
    };

    const poll = async () => {
      if (closed || pollInFlight) return;
      if (document.visibilityState === "hidden") return;
      if (socket && socket.readyState <= WebSocket.OPEN) {
        // OPEN or CONNECTING — the WebSocket path is already in charge.
        stopPolling();
        return;
      }

      pollInFlight = true;
      try {
        const response = await fetch("/api/public/attendance", {
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) return;
        const payload = (await response.json()) as SnapshotPayload;
        if (
          !payload?.ok ||
          typeof payload.date !== "string" ||
          typeof payload.timeZone !== "string" ||
          !Array.isArray(payload.rows)
        ) {
          return;
        }
        applySnapshot({
          date: payload.date,
          timeZone: payload.timeZone,
          rows: payload.rows,
        });
        // While the WebSocket is down, successful polling is still live data;
        // otherwise the board stays labelled "offline" even though it keeps
        // refreshing every 15 seconds.
        setStatus("live");
      } catch {
        // Keep showing the last known snapshot while offline.
      } finally {
        pollInFlight = false;
      }
    };

    const startPolling = () => {
      if (closed || pollTimer !== undefined) return;
      if (document.visibilityState === "hidden") return;
      if (socket && socket.readyState <= WebSocket.OPEN) return;
      void poll();
      pollTimer = setInterval(() => {
        void poll();
      }, FALLBACK_POLL_MS);
    };

    const scheduleReconnect = () => {
      if (closed) return;
      // A hidden tab must not create a reconnect storm. The visibility
      // handler reconnects once as soon as the tab is shown again.
      if (document.visibilityState === "hidden") return;
      stopReconnectTimer();
      const base = Math.min(MAX_RECONNECT_DELAY_MS, 1_000 * 2 ** retry);
      // Jitter avoids all open tabs reconnecting at exactly the same moment.
      const delay = Math.round(base * (0.7 + Math.random() * 0.6));
      retry = Math.min(retry + 1, 5);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = undefined;
        connect();
      }, delay);
    };

    const markUnhealthy = (ws: WebSocket, reason: string) => {
      try {
        ws.close(4000, reason);
      } catch {
        // The onclose handler performs the actual recovery.
      }
    };

    const startHealthChecks = (ws: WebSocket) => {
      lastPongAt = Date.now();
      pingSentAt = 0;

      const sendPing = () => {
        if (document.visibilityState === "hidden") return;
        if (ws.readyState !== WebSocket.OPEN) return;
        if (pingSentAt && Date.now() - pingSentAt > PONG_TIMEOUT_MS) {
          markUnhealthy(ws, "pong timeout");
          return;
        }
        pingSentAt = Date.now();
        try {
          ws.send(JSON.stringify({ type: "ping" }));
        } catch {
          markUnhealthy(ws, "ping failed");
        }
      };

      pingTimer = setInterval(sendPing, PING_INTERVAL_MS);
      // A 30-second ping interval alone would leave a dead socket undetected
      // for too long, so check the outstanding ping more frequently.
      healthTimer = setInterval(() => {
        if (document.visibilityState === "hidden") return;
        if (ws.readyState !== WebSocket.OPEN) return;
        if (
          (pingSentAt && Date.now() - pingSentAt > PONG_TIMEOUT_MS) ||
          Date.now() - lastPongAt > PING_INTERVAL_MS + PONG_TIMEOUT_MS
        ) {
          markUnhealthy(ws, "stale connection");
        }
      }, HEALTH_CHECK_MS);
    };

    const connect = () => {
      if (closed) return;
      if (document.visibilityState === "hidden") return;
      if (
        socket &&
        (socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      stopReconnectTimer();
      setStatus((current) => (current === "live" ? current : "connecting"));

      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(
        `${protocol}://${window.location.host}/api/public/live`,
      );
      socket = ws;

      ws.onopen = () => {
        stopStableTimer();
        stopPolling();
        setStatus("live");
        startHealthChecks(ws);
        // Backoff is reset only after the connection proves stable. A server
        // that accepts and immediately closes keeps the longer delay.
        stableTimer = setTimeout(() => {
          retry = 0;
          stableTimer = undefined;
        }, STABLE_CONNECTION_MS);
      };

      ws.onmessage = (event) => {
        let message: LiveServerMessage;
        try {
          message = JSON.parse(String(event.data)) as LiveServerMessage;
        } catch {
          return;
        }

        if (message.type === "pong") {
          lastPongAt = Date.now();
          pingSentAt = 0;
          return;
        }

        switch (message.type) {
          case "snapshot":
            if (
              typeof message.date !== "string" ||
              typeof message.timeZone !== "string" ||
              !Array.isArray(message.rows)
            ) {
              break;
            }
            lastPongAt = Date.now();
            pingSentAt = 0;
            stopPolling();
            applySnapshot(message);
            setStatus("live");
            break;
          case "upsert":
            if (
              typeof message.date !== "string" ||
              !message.row ||
              typeof message.row.ref !== "string"
            ) {
              break;
            }
            if (message.date !== dateRef.current) break;
            setRows((current) => {
              const next = current.filter(
                (row) => row.ref !== message.row.ref,
              );
              next.push(message.row);
              return sortRows(next);
            });
            break;
          case "remove":
            if (
              typeof message.date !== "string" ||
              typeof message.ref !== "string"
            ) {
              break;
            }
            if (message.date !== dateRef.current) break;
            setRows((current) =>
              current.filter((row) => row.ref !== message.ref),
            );
            break;
          case "reset":
            if (
              typeof message.date !== "string" ||
              typeof message.timeZone !== "string"
            ) {
              break;
            }
            lastPongAt = Date.now();
            pingSentAt = 0;
            dateRef.current = message.date;
            setDate(message.date);
            setTimeZone(message.timeZone);
            setRows([]);
            setStatus("live");
            // Ask for the authoritative snapshot for the new day in case a
            // publish raced with the midnight reset; throttling on the server
            // bounds the cost.
            try {
              ws.send(JSON.stringify({ type: "resync" }));
            } catch {
              // The close handler will reconnect.
            }
            break;
          default:
            break;
        }
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // onclose will run next.
        }
      };

      ws.onclose = () => {
        stopPing();
        stopStableTimer();
        if (socket === ws) socket = null;
        if (closed) return;
        setStatus("offline");
        startPolling();
        scheduleReconnect();
      };
    };

    const onVisibilityChange = () => {
      if (closed) return;
      if (document.visibilityState === "hidden") {
        // Stop HTTP polling in hidden tabs and reset the outstanding ping so
        // the next visible check starts from a clean slate.
        stopPolling();
        pingSentAt = 0;
        return;
      }

      if (socket && socket.readyState === WebSocket.OPEN) {
        stopPolling();
        try {
          socket.send(JSON.stringify({ type: "resync" }));
        } catch {
          markUnhealthy(socket, "resync failed");
        }
        return;
      }

      if (socket && socket.readyState === WebSocket.CONNECTING) return;
      stopPolling();
      stopReconnectTimer();
      connect();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    connect();

    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      stopReconnectTimer();
      stopPing();
      stopPolling();
      stopStableTimer();
      socket?.close();
    };
    // The socket must live for the whole page session; date is handled in handler logic.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { rows, date, timeZone, status };
}
