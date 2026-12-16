import type { SessionUser } from "./types";

/**
 * Who may use `/pass/:token`.
 *
 * The card token alone used to be the credential, which meant anyone holding a
 * printed card (or its link) could record attendance for that member. The
 * browser session now decides:
 *
 *   admin → any card, and the punch is approved without the member queue.
 *   self  → only their own card; the approval setting applies as usual.
 *   other → signed in as a different member: no access.
 *   guest → not signed in: no access, but offered a login link.
 */
export type PassAccess = "admin" | "self" | "other" | "guest";

export function resolvePassAccess(
  viewer: SessionUser | null,
  studentId: string,
): PassAccess {
  if (!viewer) return "guest";
  if (viewer.role === "admin") return "admin";
  return viewer.studentId === studentId ? "self" : "other";
}

/** True when the viewer is allowed to punch for this student. */
export function canPunchPass(
  access: PassAccess,
): access is "admin" | "self" {
  return access === "admin" || access === "self";
}
