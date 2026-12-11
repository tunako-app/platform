-- The links graph: one row per (from, to, rel). The same event delivered twice, or two events citing the
-- same object the same way, collapse into the first row (ON CONFLICT DO NOTHING in the handler).
CREATE TABLE IF NOT EXISTS edges (
  from_urn   text NOT NULL,
  to_urn     text NOT NULL,
  rel        text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  event_id   uuid NOT NULL,
  UNIQUE (from_urn, to_urn, rel)
);
CREATE INDEX IF NOT EXISTS edges_to ON edges (to_urn);
