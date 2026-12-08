/**
 * End-to-end check of the live attendance board over a real WebSocket.
 *
 *   node scripts/e2e-live.mjs
 *
 * Exercises the whole phase-2 path: handshake, snapshot, ping/pong, resync,
 * origin rejection, and a real attendance change fanning out to every open
 * socket.
 */
import WebSocket from "ws";

const BASE = process.env.BASE ?? "http://127.0.0.1:3000";
const ORIGIN = BASE;
const WS_URL = `${BASE.replace(/^http/, "ws")}/api/public/live`;

/** The row the admin action below rewrites, and the time it is set back to. */
const ROW_ID = "9eabf24d-2187-4ca5-8863-df1e452507ab";
const ROW_REF = "76ef328e-8e4e-4e55-8200-0e64a8a99780";
const ORIGINAL_ENTRY_TIME = "13:37";
const CHANGED_ENTRY_TIME = "13:38";

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

function openSocket(origin = ORIGIN) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL, {
      headers: origin === null ? {} : { Origin: origin },
    });
    const received = [];
    const waiters = [];

    const deliver = (message) => {
      received.push(message);
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        const waiter = waiters[i];
        if (!waiter.test(message)) continue;
        waiters.splice(i, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      }
    };

    ws.on("message", (data) => {
      try {
        deliver(JSON.parse(String(data)));
      } catch {
        // A frame we cannot parse must not take the connection down.
      }
    });
    ws.on("error", () => {
      // Reported through `close`/`unexpected-response` below.
    });
    ws.on("unexpected-response", (_req, res) => {
      reject(new Error(`unexpected-response:${res.statusCode}`));
    });
    ws.on("close", (code) => {
      for (const waiter of waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error(`closed:${code}`));
      }
    });
    ws.on("open", () => {
      resolve({
        ws,
        received,
        send: (payload) => ws.send(JSON.stringify(payload)),
        waitFor(test, timeoutMs = 10_000) {
          const already = received.find(test);
          if (already) return Promise.resolve(already);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              const i = waiters.findIndex((w) => w.timer === timer);
              if (i >= 0) waiters.splice(i, 1);
              rej(new Error("timeout waiting for message"));
            }, timeoutMs);
            waiters.push({ test, timer, resolve: res, reject: rej });
          });
        },
        close: () => ws.close(),
      });
    });
  });
}

async function adminLogin() {
  const response = await fetch(`${BASE}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({
      username: process.env.ADMIN_USER ?? "admin1",
      password: process.env.ADMIN_PASS ?? "TestPass!123",
    }),
    redirect: "manual",
  });
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error(`login failed: ${response.status}`);
  return cookie;
}

async function updateAttendance(cookie, id, entryTime) {
  const body = new URLSearchParams({
    intent: "update",
    id,
    entryTime,
    exitTime: "",
  });
  const response = await fetch(`${BASE}/admin/attendance`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: ORIGIN,
      Cookie: cookie,
    },
    body,
    redirect: "manual",
  });
  return response.status;
}

async function main() {
  // 1. Handshake + snapshot
  const board = await openSocket();
  const snapshot = await board.waitFor((m) => m.type === "snapshot");
  check(
    "connect returns a snapshot",
    typeof snapshot.date === "string" &&
      typeof snapshot.timeZone === "string" &&
      Array.isArray(snapshot.rows),
    `date=${snapshot.date} tz=${snapshot.timeZone} rows=${snapshot.rows.length}`,
  );

  // 2. Ping / pong keep-alive
  board.send({ type: "ping" });
  const pong = await board.waitFor((m) => m.type === "pong");
  check("ping is answered with pong", pong.type === "pong");

  // 3. Resync asks for a fresh snapshot
  board.send({ type: "resync" });
  const resynced = await board.waitFor(
    (m) => m.type === "snapshot" && m !== snapshot,
  );
  check("resync returns a new snapshot", resynced.type === "snapshot");

  // 4. A second board must receive the same broadcast (fan-out, not 1:1)
  const second = await openSocket();
  await second.waitFor((m) => m.type === "snapshot");

  // 5. A real attendance change must reach both sockets as an upsert
  const cookie = await adminLogin();
  const changedStatus = await updateAttendance(
    cookie,
    ROW_ID,
    CHANGED_ENTRY_TIME,
  );
  const onFirst = await board.waitFor(
    (m) => m.type === "upsert" && m.row?.ref === ROW_REF,
    15_000,
  );
  const onSecond = await second.waitFor(
    (m) => m.type === "upsert" && m.row?.ref === ROW_REF,
    15_000,
  );
  check(
    "attendance change reaches every open board",
    changedStatus < 400 && onFirst.type === "upsert" && onSecond.type === "upsert",
    `action=${changedStatus} first=${onFirst.type} second=${onSecond.type} seat=${onFirst.row?.seatNo}`,
  );

  // 6. Put the row back so the demo data stays as it was
  const restoredStatus = await updateAttendance(
    cookie,
    ROW_ID,
    ORIGINAL_ENTRY_TIME,
  );
  check("row restored", restoredStatus < 400, `status=${restoredStatus}`);

  board.close();
  second.close();

  // 7. A cross-origin upgrade must be refused before the socket opens
  let rejected = "not-attempted";
  try {
    await openSocket("https://evil.example");
    rejected = "accepted";
  } catch (error) {
    rejected = String(error.message);
  }
  check(
    "cross-origin upgrade is refused",
    rejected.includes("403"),
    rejected,
  );

  // 8. Plain HTTP to the socket path still answers 426, which is what makes
  //    the client hook fall back to polling.
  const plain = await fetch(`${BASE}/api/public/live`);
  check(
    "plain HTTP to the socket path returns 426",
    plain.status === 426,
    `status=${plain.status}`,
  );

  console.log(failures === 0 ? "\nall live-board checks passed" : `\n${failures} FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error("e2e failed:", error);
  process.exitCode = 1;
});
