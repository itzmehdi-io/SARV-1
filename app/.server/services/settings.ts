import { env } from "~/.server/env";
import {
  DEFAULT_CAMP_NAME,
  DEFAULT_GRADES,
  DEFAULT_ORG_NAME,
  DEFAULT_TIMEZONE,
  WORK_DAYS,
  defaultWorkHours,
} from "~/shared/constants";
import type { AppSettings, WorkHours } from "~/shared/types";
import { isHallId, type HallId } from "~/shared/seat-layout";
import {
  normalizeCardNumber,
  normalizeSheba,
} from "~/shared/persian";
import { isClockTime, normalizeClockTime } from "~/shared/time";
import {
  DEFAULT_CAMP_INTRO_BOXES,
  type CampGalleryImage,
  type CampIntroBox,
} from "~/shared/camp-intro";
import {
  campGalleryImageSchema,
  campIntroBoxSchema,
} from "~/shared/schemas";

type Cache = { value: AppSettings; at: number };
let cache: Cache | null = null;
let cacheGeneration = 0;

function parseTimezone(value: string | undefined): string {
  const tz = value?.trim();
  if (!tz) return DEFAULT_TIMEZONE;
  try {
    // Throws RangeError for an unknown IANA zone; a bad stored value must
    // not take every page down with it.
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}
const TTL_MS = 20_000;

function parseGraders(value: string | undefined): string[] {
  if (!value) return DEFAULT_GRADES;
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.every((v) => typeof v === "string")) {
      return parsed.length ? parsed : DEFAULT_GRADES;
    }
  } catch {
    // ignore malformed value
  }
  return DEFAULT_GRADES;
}

function parseIntOr(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * Work-hour boundaries accept 24:00 only as an end marker. A stored start of
 * 24:00 is normalised to 00:00 so the value stays a real time of day.
 */
function parseWorkHourTime(
  value: unknown,
  fallback: string,
  isEnd: boolean,
): string {
  if (typeof value !== "string" || !isClockTime(value)) return fallback;
  if (isEnd && value === "24:00") return "24:00";
  return normalizeClockTime(value);
}

function parseWorkHours(value: string | undefined): WorkHours {
  const base = defaultWorkHours();
  if (!value) return base;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return base;
    for (const day of WORK_DAYS) {
      const raw = parsed[day.key] as Partial<Record<string, unknown>> | undefined;
      if (!raw || typeof raw !== "object") continue;
      base[day.key] = {
        enabled: Boolean(raw.enabled),
        start: parseWorkHourTime(raw.start, base[day.key].start, false),
        end: parseWorkHourTime(raw.end, base[day.key].end, true),
      };
    }
  } catch {
    // ignore malformed value
  }
  return base;
}

function parseDisabledHalls(value: string | undefined): HallId[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) {
      return [...new Set(parsed.filter(isHallId))];
    }
  } catch {
    // ignore malformed value
  }
  return [];
}

function parseCampIntroBoxes(value: string | undefined): CampIntroBox[] {
  if (!value) return DEFAULT_CAMP_INTRO_BOXES;
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return DEFAULT_CAMP_INTRO_BOXES;
    const boxes: CampIntroBox[] = [];
    for (const item of parsed) {
      const result = campIntroBoxSchema.safeParse(item);
      if (!result.success) return DEFAULT_CAMP_INTRO_BOXES;
      boxes.push(result.data);
    }
    return boxes;
  } catch {
    return DEFAULT_CAMP_INTRO_BOXES;
  }
}

function parseCampGallery(value: string | undefined): CampGalleryImage[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    const images: CampGalleryImage[] = [];
    for (const item of parsed) {
      const result = campGalleryImageSchema.safeParse(item);
      if (!result.success) return [];
      images.push(result.data);
    }
    return images;
  } catch {
    return [];
  }
}

export async function getSettings(force = false): Promise<AppSettings> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const generation = cacheGeneration;

  const result = await env.DB.prepare("SELECT key, value FROM settings").all<{
    key: string;
    value: string;
  }>();
  const map = new Map(result.results.map((row) => [row.key, row.value]));

  const value: AppSettings = {
    campName: map.get("camp_name")?.trim() || DEFAULT_CAMP_NAME,
    timezone: parseTimezone(map.get("timezone")),
    grades: parseGraders(map.get("grades")),
    requireAttendanceApproval: map.get("require_attendance_approval") === "true",
    studentSessionDays: parseIntOr(map.get("student_session_days"), 7),
    adminSessionHours: parseIntOr(map.get("admin_session_hours"), 24),
    workHours: parseWorkHours(map.get("work_hours")),
    disabledSeatHalls: parseDisabledHalls(map.get("disabled_seat_halls")),
    // Home-page blocks are visible unless the admin explicitly switched them off.
    showPublicAttendance: map.get("show_public_attendance") !== "false",
    showPublicSeats: map.get("show_public_seats") !== "false",
    orgName: map.get("org_name")?.trim() || DEFAULT_ORG_NAME,
    orgLogo: map.get("org_logo")?.trim() || null,
    campIntroBoxes: parseCampIntroBoxes(map.get("camp_intro_boxes")),
    campGallery: parseCampGallery(map.get("camp_gallery")),
    paymentCardNumber: normalizeCardNumber(
      map.get("payment_card_number") ?? "",
    ),
    paymentCardHolder: map.get("payment_card_holder")?.trim() ?? "",
    paymentSheba: normalizeSheba(map.get("payment_sheba") ?? ""),
  };

  // A read that started before a save must not repopulate the cache with
  // pre-save values after the save invalidated it.
  if (generation === cacheGeneration) {
    cache = { value, at: Date.now() };
  }
  return value;
}

export function invalidateSettingsCache() {
  cache = null;
  cacheGeneration += 1;
}

export async function setAttendanceApproval(
  enabled: boolean,
  updatedBy: string,
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by)
     VALUES ('require_attendance_approval', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value,
       updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  )
    .bind(String(enabled), new Date().toISOString(), updatedBy)
    .run();
  invalidateSettingsCache();
}

export async function saveSettings(
  input: Omit<AppSettings, "grades" | "campIntroBoxes" | "campGallery"> & {
    grades: string[];
  },
  updatedBy: string,
): Promise<void> {
  const now = new Date().toISOString();
  const rows: Array<[string, string]> = [
    ["camp_name", input.campName],
    ["timezone", input.timezone],
    ["grades", JSON.stringify(input.grades)],
    ["require_attendance_approval", String(input.requireAttendanceApproval)],
    ["student_session_days", String(input.studentSessionDays)],
    ["admin_session_hours", String(input.adminSessionHours)],
    ["work_hours", JSON.stringify(input.workHours)],
    ["disabled_seat_halls", JSON.stringify(input.disabledSeatHalls)],
    ["show_public_attendance", String(input.showPublicAttendance)],
    ["show_public_seats", String(input.showPublicSeats)],
    ["org_name", input.orgName],
    ["org_logo", input.orgLogo ?? ""],
    ["payment_card_number", input.paymentCardNumber],
    ["payment_card_holder", input.paymentCardHolder],
    ["payment_sheba", input.paymentSheba],
  ];
  await env.DB.batch(
    rows.map(([key, value]) =>
      env.DB.prepare(
        `INSERT INTO settings (key, value, updated_at, updated_by)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value,
           updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      ).bind(key, value, now, updatedBy),
    ),
  );
  invalidateSettingsCache();
}

export async function saveCampIntro(
  input: { boxes: CampIntroBox[]; gallery: CampGalleryImage[] },
  updatedBy: string,
): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO settings (key, value, updated_at, updated_by)
       VALUES ('camp_intro_boxes', ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value,
         updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ).bind(JSON.stringify(input.boxes), now, updatedBy),
    env.DB.prepare(
      `INSERT INTO settings (key, value, updated_at, updated_by)
       VALUES ('camp_gallery', ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value,
         updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ).bind(JSON.stringify(input.gallery), now, updatedBy),
  ]);
  invalidateSettingsCache();
}
