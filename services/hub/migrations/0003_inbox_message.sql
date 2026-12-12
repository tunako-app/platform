-- "For you" gains `message`: a new end to end encrypted message in a conversation. The server never sees its text, so the
-- item cites the conversation, and a new message raises the same item again (it is unique per user, object and reason).
ALTER TABLE inbox_items DROP CONSTRAINT IF EXISTS inbox_items_reason_check;
ALTER TABLE inbox_items ADD CONSTRAINT inbox_items_reason_check CHECK (reason IN ('mention', 'assigned', 'message'));
