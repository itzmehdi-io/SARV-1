-- Track when each side last opened a ticket so the navigation badges clear as
-- soon as the conversation is read. A reply bumps updated_at, which makes the
-- ticket unread again for the other side.
ALTER TABLE support_tickets ADD COLUMN student_read_at TEXT;
ALTER TABLE support_tickets ADD COLUMN admin_read_at TEXT;
