-- Access tokens that must stop working before they expire. `sid` null means every session of the user.
-- Fed by the `<app>-revocations` consumer; the guard reads an in-memory copy, not this table.
CREATE TABLE IF NOT EXISTS revocations (
  user_id    text NOT NULL,
  sid        text,
  revoked_at timestamptz NOT NULL
);
-- One row per user and session (null counts as one session value), the latest revocation wins.
CREATE UNIQUE INDEX IF NOT EXISTS revocations_key ON revocations (user_id, (coalesce(sid, '')));
