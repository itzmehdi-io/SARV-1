import { requireApiAdmin } from "~/.server/guards";
import { getAdminAttendanceForStudent } from "~/.server/services/attendance";
import { getSettings } from "~/.server/services/settings";
import { isDateString, localTimeString } from "~/shared/date";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Look up one member's attendance state for a date so the manual-attendance
 * dialog can decide whether to show the entry or exit form.
 */
export async function loader({
  request,
}: {
  request: Request;
}): Promise<Response> {
  try {
    await requireApiAdmin(request);
  } catch (error) {
    if (error instanceof Response) return error;
    throw error;
  }

  const url = new URL(request.url);
  const studentId = (url.searchParams.get("studentId") ?? "").trim();
  const date = (url.searchParams.get("date") ?? "").trim();
  if (!studentId || !isDateString(date)) {
    return json(
      { ok: false, error: "عضو یا تاریخ نامعتبر است.", studentId, date },
      400,
    );
  }

  const [settings, rows] = await Promise.all([
    getSettings(),
    getAdminAttendanceForStudent(studentId, date),
  ]);

  return json({
    ok: true,
    studentId,
    date,
    rows: rows.map((row) => ({
      id: row.id,
      slot: row.slot,
      entryTime: localTimeString(row.entryAt, settings.timezone),
      exitTime: row.exitAt
        ? localTimeString(row.exitAt, settings.timezone)
        : null,
      entryStatus: row.entryStatus,
      exitStatus: row.exitStatus,
    })),
  });
}
