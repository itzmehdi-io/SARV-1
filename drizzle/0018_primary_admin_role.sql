-- The install-created administrator must hold the primary (owner) role.
--
-- 0001 promoted the first admin only at migration time, when a fresh install
-- still has no admin rows, and create-admin assigns "owner" only when no
-- owner row exists at creation time. An install admin that ended up with the
-- plain "admin" column value (restored database, second account created
-- during setup, …) was therefore mapped to the base «مدیر» label by the 0017
-- backfill and could not manage administrators or assign roles at all.
-- create-admin also never wrote an admin_roles row, so a fresh owner existed
-- only in the legacy column.
--
-- Repair all three states. Every statement is idempotent, and a site that
-- already has an owner is left untouched.

-- Legacy column says owner, roles table has no row (fresh create-admin).
INSERT OR IGNORE INTO admin_roles (admin_id, role, assigned_at)
SELECT id, 'owner', created_at FROM admins WHERE role = 'owner';

-- Roles table says owner, legacy column disagrees.
UPDATE admins
SET role = 'owner'
WHERE role <> 'owner'
  AND id IN (SELECT admin_id FROM admin_roles WHERE role = 'owner');

-- No owner anywhere: promote the earliest active administrator — the one
-- created at install time — mirroring what 0001 did for pre-owner databases.
UPDATE admins
SET role = 'owner'
WHERE id = (
  SELECT id FROM admins
  ORDER BY is_active DESC, created_at ASC, id ASC
  LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM admins WHERE role = 'owner')
AND NOT EXISTS (SELECT 1 FROM admin_roles WHERE role = 'owner');

-- The promoted administrator gets the matching roles-table row.
INSERT OR IGNORE INTO admin_roles (admin_id, role, assigned_at)
SELECT id, 'owner', created_at FROM admins WHERE role = 'owner';
