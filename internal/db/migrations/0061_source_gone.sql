-- Set with removed_at when a check finds the item gone from its site, until the owner dismisses the notice.
ALTER TABLE card_source ADD COLUMN gone_at timestamptz;
ALTER TABLE lorebook_source ADD COLUMN gone_at timestamptz;
