-- 0018 promoted the install admin only when no owner existed anywhere.
-- That still leaves a site locked out of admin management when the only
-- owner is inactive, or when admin_roles holds an orphan owner row whose
-- admin was deleted: an owner "exists" on paper, but nobody who can sign
-- in holds the primary role. Repair by active ownership instead.
--
-- Idempotent; a site with an active owner is left untouched.

-- Orphan role rows (admin deleted) must not count as an existing owner.
DELETE FROM admin_roles
WHERE admin_id NOT IN (SELECT id FROM admins);

-- Legacy column / roles table sync, as in 0018 (covers rows written since).
INSERT OR IGNORE INTO admin_roles (admin_id, role, assigned_at)
SELECT id, 'owner', created_at FROM admins WHERE role = 'owner';

UPDATE admins
SET role = 'owner'
WHERE role <> 'owner'
  AND id IN (SELECT admin_id FROM admin_roles WHERE role = 'owner');

-- No ACTIVE owner: promote the earliest active administrator — the one
-- created at install time — even if an inactive owner row exists.
UPDATE admins
SET role = 'owner'
WHERE id = (
  SELECT id FROM admins
  WHERE is_active = 1
  ORDER BY created_at ASC, id ASC
  LIMIT 1
)
AND NOT EXISTS (
  SELECT 1 FROM admins WHERE role = 'owner' AND is_active = 1
)
AND NOT EXISTS (
  SELECT 1 FROM admin_roles ar
  JOIN admins a ON a.id = ar.admin_id
  WHERE ar.role = 'owner' AND a.is_active = 1
);

INSERT OR IGNORE INTO admin_roles (admin_id, role, assigned_at)
SELECT id, 'owner', created_at FROM admins WHERE role = 'owner';
