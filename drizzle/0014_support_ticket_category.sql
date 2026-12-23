-- Let members classify their support tickets so admins can filter by topic.
ALTER TABLE support_tickets ADD COLUMN category TEXT NOT NULL DEFAULT 'عمومی';
CREATE INDEX IF NOT EXISTS idx_support_tickets_category ON support_tickets(category);
