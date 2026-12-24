-- Record close/reopen events so the conversation thread can show a divider with
-- the exact time of each status change, including after a ticket is reopened.
CREATE TABLE support_ticket_status_events (
  id TEXT PRIMARY KEY NOT NULL,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  event TEXT NOT NULL CHECK (event IN ('closed', 'reopened')),
  created_at TEXT NOT NULL
);

CREATE INDEX support_ticket_status_events_ticket_idx
  ON support_ticket_status_events(ticket_id, created_at);

-- Backfill already-closed tickets from their stored closing timestamp.
INSERT INTO support_ticket_status_events (id, ticket_id, event, created_at)
SELECT lower(hex(randomblob(16))), id, 'closed', closed_at
FROM support_tickets
WHERE status = 'done' AND closed_at IS NOT NULL;
