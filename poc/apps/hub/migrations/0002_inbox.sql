-- "For you": one row per (person, object, reason). A mention or an assignment seen twice collapses into
-- the first row. `read_at` is set when the person opens the bar's popover.
CREATE TABLE IF NOT EXISTS inbox_items (
  id         bigserial PRIMARY KEY,
  user_id    text NOT NULL,
  reason     text NOT NULL CHECK (reason IN ('mention', 'assigned')),
  actor_id   text NOT NULL,
  object_urn text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at    timestamptz,
  UNIQUE (user_id, object_urn, reason)
);
CREATE INDEX IF NOT EXISTS inbox_items_user ON inbox_items (user_id, created_at DESC);
