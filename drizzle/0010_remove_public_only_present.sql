-- The public attendance page now always lists every approved entry of the
-- current day (including members who have already left). Pending punches stay
-- hidden. Remove the obsolete settings key left by older installations.
DELETE FROM settings WHERE key = 'public_only_present';
