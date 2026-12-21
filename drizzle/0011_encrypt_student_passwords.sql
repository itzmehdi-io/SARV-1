-- Member passwords must be recoverable by the primary admin but must never be
-- stored as plaintext. `password_plain` held an exact copy of every password;
-- this column holds an AES-256-GCM ciphertext instead. SQL cannot encrypt, so
-- the migration runner copies/encrypts the legacy values and then blanks
-- `password_plain` (see `encryptLegacyPasswords` in `app/.server/db/migrate.ts`).
ALTER TABLE student_accounts ADD COLUMN password_secret TEXT;
