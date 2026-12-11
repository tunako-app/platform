-- Files live in Postgres in the POC (production: object storage). Text only, at most 1 MB: the
-- service enforces both, the CHECK is the last line of defence.
CREATE TABLE files (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  owner_id    text NOT NULL,
  mime_type   text NOT NULL CHECK (mime_type IN ('text/plain', 'text/markdown')),
  size        integer NOT NULL CHECK (size >= 0 AND size <= 1048576),
  content     bytea NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX files_created_at_idx ON files (created_at DESC);
