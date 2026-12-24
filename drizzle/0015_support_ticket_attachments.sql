-- File attachments for support ticket messages. Files are stored inline as
-- base64 in SQLite and served through an authenticated download route.
CREATE TABLE support_ticket_attachments (
  id TEXT PRIMARY KEY NOT NULL,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES support_ticket_messages(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX support_ticket_attachments_ticket_idx
  ON support_ticket_attachments(ticket_id);
CREATE INDEX support_ticket_attachments_message_idx
  ON support_ticket_attachments(message_id);
