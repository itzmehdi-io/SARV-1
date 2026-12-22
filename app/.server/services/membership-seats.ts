import { env } from "~/.server/env";
import { todayLocalDate } from "~/shared/date";
import { getSettings } from "./settings";

/**
 * Releases seats held by members whose membership has ended.
 *
 * `membership_end` is inclusive, so a membership ending today is still active;
 * the seat is freed once the camp-local date is past the end date. Clearing
 * `seat_no` also lifts the unique-seat reservation, allowing both the expired
 * member (on renewal) and everyone else to pick that seat again.
 */
export async function releaseExpiredSeats(today?: string): Promise<number> {
  const date = today ?? todayLocalDate((await getSettings()).timezone);
  const result = await env.DB.prepare(
    `UPDATE students
        SET seat_no = 0, updated_at = ?
      WHERE seat_no > 0
        AND membership_end IS NOT NULL
        AND membership_end < ?`,
  )
    .bind(new Date().toISOString(), date)
    .run();
  return result.meta?.changes ?? 0;
}
