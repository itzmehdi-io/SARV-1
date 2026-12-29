/**
 * Administrator role vocabulary shared by the client UI and the server guards.
 *
 * The primary role (`owner`) and the developer role (`developer`) are
 * privileged: only an owner may assign them. Every other role is a plain label
 * grouping administrators by duty (monitor, accountant, manager, or any custom
 * role added by a developer/owner).
 */
export const ADMIN_ROLE_OWNER = "owner";
export const ADMIN_ROLE_DEVELOPER = "developer";
export const ADMIN_ROLE_MANAGER = "مدیر";
export const ADMIN_ROLE_ACCOUNTANT = "حسابداری";
/** Legacy spelling kept as an input alias; it always resolves to حسابداری. */
const ADMIN_ROLE_ACCOUNTANT_ALIAS = "حسابدار";

export const PRIVILEGED_ADMIN_ROLES = [
  ADMIN_ROLE_OWNER,
  ADMIN_ROLE_DEVELOPER,
] as const;

export const BUILTIN_ADMIN_ROLES = [
  ADMIN_ROLE_OWNER,
  ADMIN_ROLE_DEVELOPER,
  ADMIN_ROLE_MANAGER,
  "مراقب",
  ADMIN_ROLE_ACCOUNTANT,
] as const;

/** Built-in roles that any admin manager may assign. */
export const BASE_ADMIN_ROLES = [
  ADMIN_ROLE_MANAGER,
  "مراقب",
  ADMIN_ROLE_ACCOUNTANT,
] as const;

/**
 * «حسابدار» and «حسابداری» describe the same duty, so both spellings collapse
 * into the single canonical role.
 */
export function canonicalAdminRole(role: string): string {
  const trimmed = role.trim();
  return trimmed === ADMIN_ROLE_ACCOUNTANT_ALIAS
    ? ADMIN_ROLE_ACCOUNTANT
    : trimmed;
}

export function isPrivilegedAdminRole(role: string): boolean {
  return role === ADMIN_ROLE_OWNER || role === ADMIN_ROLE_DEVELOPER;
}

/**
 * Technical issue reports are handled by developers and by the primary admin
 * (owner), who has full access to every part of the panel.
 */
export function canAccessTechnicalReports(user: {
  isPrimary: boolean;
  isDeveloper: boolean;
}): boolean {
  return user.isPrimary || user.isDeveloper;
}

/**
 * Resolves the roles of an administrator from the multi-role table, falling
 * back to the legacy single `admins.role` column for rows written before the
 * roles table existed (or by scripts that only insert into `admins`).
 */
export function normalizeAdminRoles(
  storedRole: string | null | undefined,
  assigned?: readonly string[] | null,
): string[] {
  const cleaned = (assigned ?? [])
    .map(canonicalAdminRole)
    .filter(Boolean);
  if (cleaned.length > 0) return [...new Set(cleaned)];
  if (storedRole === ADMIN_ROLE_OWNER) return [ADMIN_ROLE_OWNER];
  if (storedRole === ADMIN_ROLE_DEVELOPER) return [ADMIN_ROLE_DEVELOPER];
  return [ADMIN_ROLE_MANAGER];
}

export function parseAdminRolesColumn(
  column: string | null | undefined,
  storedRole: string | null | undefined,
): string[] {
  const assigned = column
    ? column
        .split(",")
        .map((role) => role.trim())
        .filter(Boolean)
    : [];
  return normalizeAdminRoles(storedRole, assigned);
}

/** The legacy single-role column mirrors the highest-privilege role. */
export function legacyAdminRoleFor(roles: readonly string[]): string {
  if (roles.includes(ADMIN_ROLE_OWNER)) return ADMIN_ROLE_OWNER;
  if (roles.includes(ADMIN_ROLE_DEVELOPER)) return ADMIN_ROLE_DEVELOPER;
  return "admin";
}

export function adminRoleLabel(role: string): string {
  if (role === ADMIN_ROLE_OWNER) return "مدیر اصلی";
  if (role === ADMIN_ROLE_DEVELOPER) return "توسعه‌دهنده";
  return role;
}

export type AdminRoleTone = "brand" | "sky" | "green" | "amber" | "slate";

export function adminRoleTone(role: string): AdminRoleTone {
  if (role === ADMIN_ROLE_OWNER) return "brand";
  if (role === ADMIN_ROLE_DEVELOPER) return "sky";
  if (role === "مراقب") return "green";
  if (role === ADMIN_ROLE_ACCOUNTANT) return "amber";
  return "slate";
}
