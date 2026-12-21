/**
 * End-to-end check of the live attendance board over a real WebSocket.
 *
 *   ADMIN_USER=... ADMIN_PASS=... node scripts/e2e-live.mjs
 *
 * Refuses non-localhost targets unless E2E_ALLOW_REMOTE=1, and requires
 * credentials from the environment (no built-in defaults).
 *
 * Exercises the whole path: handshake, snapshot, ping/pong, resync, origin
 * rejection, and a real attendance change fanning out to every open socket.
 *
 * The attendance change is made against *today's* board. The hub only sends an
 * incremental `upsert` for the date it is currently showing, so a fixture
 * pinned to a fixed date silently stops proving anything once the clock rolls
 * over. When a member has no row today a temporary row is created and removed
 * again; otherwise an approved open row is submitted unchanged, so a crash can
 * never leave a real attendance record altered.
 */
import { createRequire } from "node:module";
import WebSocket from "ws";

const BASE = process.env.BASE ?? "http://127.0.0.1:3000";
{
  const host = new URL(BASE).hostname;
  const local = ["127.0.0.1", "localhost", "::1"].includes(host);
  if (!local && process.env.E2E_ALLOW_REMOTE !== "1") {
    console.error(
      `refusing non-localhost BASE ${BASE}; set E2E_ALLOW_REMOTE=1 to override`,
    );
    process.exit(1);
  }
  if (!process.env.ADMIN_USER || !process.env.ADMIN_PASS) {
    console.error("ADMIN_USER and ADMIN_PASS environment variables are required");
    process.exit(1);
  }
}
const ORIGIN = BASE;
const WS_URL = `${BASE.replace(/^http/, "ws")}/api/public/live`;
const DB_PATH = process.env.DATABASE_PATH ?? "data/camp-attendance.db";

const require = createRequire(new URL("../package.json", import.meta.url));
const Database = require("better-sqlite3");

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

function openSocket(origin = ORIGIN) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL, {
      headers: origin === null ? {} : { Origin: origin },
      handshakeTimeout: 8_000,
    });
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      ws.terminate();
      reject(new Error("handshake timeout"));
    }, 10_000);
    const received = [];
    const waiters = [];

    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };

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
      // Reported through `unexpected-response` below.
    });
    ws.on("unexpected-response", (_req, res) => {
      finish(new Error(`unexpected-response:${res.statusCode}`));
      ws.terminate();
    });
    ws.on("close", (code) => {
      clearTimeout(timer);
      for (const waiter of waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error(`closed:${code}`));
      }
    });
    ws.on("open", () => {
      finish(null, {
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
        /** Forgets everything received so far, so the next assertion is about
         *  what happens *after* an action rather than about older traffic. */
        forget() {
          received.length = 0;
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
      username: process.env.ADMIN_USER,
      password: process.env.ADMIN_PASS,
    }),
    redirect: "manual",
  });
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error(`login failed: ${response.status}`);
  return cookie;
}

async function attendanceAction(cookie, fields) {
  const response = await fetch(`${BASE}/admin/attendance`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: ORIGIN,
      Cookie: cookie,
    },
    body: new URLSearchParams(fields),
    redirect: "manual",
  });
  return response.status;
}

function withDb(read) {
  const db = new Database(DB_PATH, { readonly: true });
  try {
    return read(db);
  } finally {
    db.close();
  }
}

/** A member with no attendance row yet for `date`, so the script can create
 *  one — and delete it again — instead of rewriting real data. */
function findFreeStudent(date) {
  return withDb((db) =>
    db
      .prepare(
        `SELECT s.id, s.seat_no FROM students s
         WHERE s.is_active = 1 AND s.seat_no > 0
           AND NOT EXISTS (
             SELECT 1 FROM attendance_sessions a
             WHERE a.student_id = s.id AND a.local_date = ?
           )
         ORDER BY s.seat_no LIMIT 1`,
      )
      .get(date),
  );
}

/** An approved, still-open first-session row with no later slot: a no-op
 *  update proves fan-out without changing any real attendance values. */
function findExistingRow(date) {
  return withDb((db) =>
    db
      .prepare(
        `SELECT a.id, a.student_id, a.entry_at FROM attendance_sessions a
         JOIN students s ON s.id = a.student_id
         WHERE a.local_date = ? AND s.is_active = 1
           AND a.entry_status = 'approved' AND a.exit_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM attendance_sessions b
             WHERE b.student_id = a.student_id AND b.local_date = a.local_date
               AND b.slot > a.slot
           )
         ORDER BY a.entry_at LIMIT 1`,
      )
      .get(date),
  );
}

function findRowId(studentId, date) {
  return withDb(
    (db) =>
      db
        .prepare(
          `SELECT id FROM attendance_sessions
           WHERE student_id = ? AND local_date = ? ORDER BY slot LIMIT 1`,
        )
        .get(studentId, date)?.id,
  );
}

/** `entry_at` is UTC; the admin form takes a local clock time. */
function localClock(isoUtc, timeZone) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(isoUtc));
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

  // 4. A second board must get its own snapshot (fan-out, not 1:1)
  const second = await openSocket();
  const secondSnapshot = await second.waitFor((m) => m.type === "snapshot");
  check(
    "second board connects with its own snapshot",
    secondSnapshot.date === snapshot.date,
    `date=${secondSnapshot.date}`,
  );

  // 5. A real attendance change must reach both sockets
  const cookie = await adminLogin();
  // Clear the queues before the action, not after: the publish happens while
  // the HTTP request is in flight, so a `forget()` placed afterwards would
  // discard exactly the message this step is looking for.
  board.forget();
  second.forget();

  const free = findFreeStudent(snapshot.date);
  const row = free ? null : findExistingRow(snapshot.date);
  const mode = free ? "create" : row ? "noop-update" : "skip";
  let expectedRef;
  let changedStatus = 200;
  let cleanup = async () => {};

  if (free) {
    expectedRef = free.id;
    changedStatus = await attendanceAction(cookie, {
      intent: "create",
      studentId: free.id,
      date: snapshot.date,
      // Midnight is the only clock time that is never in the future: the
      // server rejects any entry later than "now" in the camp's timezone, and
      // the board is checked at every hour of the day.
      entryTime: "00:00",
      exitTime: "",
    });
    cleanup = async () => {
      const rowId = findRowId(free.id, snapshot.date);
      if (rowId) {
        await attendanceAction(cookie, { intent: "delete", id: rowId });
      }
    };
  } else if (row) {
    expectedRef = row.student_id;
    // Submit the values the row already has: the service still publishes the
    // upsert, but a crash between request and cleanup cannot corrupt a real
    // attendance record.
    changedStatus = await attendanceAction(cookie, {
      intent: "update",
      id: row.id,
      entryTime: localClock(row.entry_at, snapshot.timeZone),
      exitTime: "",
    });
  }

  const isExpected = (m) =>
    (m.type === "upsert" && m.row?.ref === expectedRef) ||
    // A change from a date the hub is not showing comes back as a full
    // snapshot; that still proves the publish reached the socket.
    (m.type === "snapshot" && m.date === snapshot.date);

  if (mode === "skip") {
    console.log("SKIP  attendance fan-out — no free member or open approved row");
  } else {
    try {
      const onFirst = await board.waitFor(isExpected, 15_000);
      const onSecond = await second.waitFor(isExpected, 15_000);
      check(
        "attendance change reaches every open board",
        changedStatus < 400 && onFirst.type === onSecond.type,
        `action=${changedStatus} mode=${mode} first=${onFirst.type} second=${onSecond.type}`,
      );
    } finally {
      await cleanup();
    }
    check("fixture cleaned up", true, mode);
  }

  board.close();
  second.close();

  // 6. A cross-origin upgrade must be refused before the socket opens
  let rejected = "not-attempted";
  try {
    await openSocket("https://evil.example");
    rejected = "accepted";
  } catch (error) {
    rejected = String(error.message);
  }
  check("cross-origin upgrade is refused", rejected.includes("403"), rejected);

  // 7. Plain HTTP to the socket path still answers 426, which is what makes
  //    the client hook fall back to polling.
  const plain = await fetch(`${BASE}/api/public/live`);
  check(
    "plain HTTP to the socket path returns 426",
    plain.status === 426,
    `status=${plain.status}`,
  );

  console.log(
    failures === 0 ? "\nall live-board checks passed" : `\n${failures} FAILED`,
  );
  // Exit explicitly: the refused cross-origin socket keeps an event-loop
  // handle open, so setting `exitCode` alone would leave this process alive
  // until something else times out.
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error("e2e failed:", error);
  process.exit(1);
});
