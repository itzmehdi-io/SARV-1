-- Multi-role administrators (custom roles can be added by developers/owner)
-- and developer-only technical issue reports filed from the account menu.

CREATE TABLE IF NOT EXISTS admin_roles (
  admin_id TEXT NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  assigned_at TEXT NOT NULL,
  PRIMARY KEY (admin_id, role)
);

CREATE INDEX IF NOT EXISTS admin_roles_role_idx ON admin_roles(role);

CREATE TABLE IF NOT EXISTS custom_admin_roles (
  name TEXT PRIMARY KEY NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL
);

-- Existing administrators keep their previous meaning: owner stays owner,
-- every regular admin account receives the base "مدیر" role.
INSERT OR IGNORE INTO admin_roles (admin_id, role, assigned_at)
SELECT id,
       CASE WHEN role IN ('owner', 'developer') THEN role ELSE 'مدیر' END,
       created_at
FROM admins;

CREATE TABLE IF NOT EXISTS technical_reports (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL UNIQUE,
  reporter_role TEXT NOT NULL CHECK (reporter_role IN ('student', 'admin')),
  reporter_id TEXT NOT NULL,
  reporter_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'waiting', 'done')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at TEXT,
  reporter_read_at TEXT,
  developer_read_at TEXT
);

CREATE INDEX IF NOT EXISTS technical_reports_status_idx
  ON technical_reports(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS technical_report_messages (
  id TEXT PRIMARY KEY NOT NULL,
  report_id TEXT NOT NULL REFERENCES technical_reports(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('reporter', 'developer')),
  sender_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS technical_report_messages_report_idx
  ON technical_report_messages(report_id, created_at);
