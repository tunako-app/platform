-- Chat schema. Channels are rows here; who may SEE one is OpenFGA's job (`member` on `channel:<id>`),
-- seeded by scripts/seed.mjs (general: the whole organization, direction: alice and bob only).
CREATE TABLE channels (
  id         text PRIMARY KEY,
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO channels (id, name, created_at)
VALUES ('general', 'general', now()), ('direction', 'direction', now() + interval '1 millisecond');

CREATE TABLE messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id text NOT NULL REFERENCES channels (id),
  author_id  text NOT NULL,
  text       text NOT NULL,
  -- URN of the message this one replies to (set on the system message of a completed task).
  thread_of  text,
  kind       text NOT NULL DEFAULT 'user' CHECK (kind IN ('user', 'system')),
  -- Set on the system message posted when a task completes.
  task_urn   text,
  -- URNs cited by the text (rel `mentions`), as a JSON array of strings.
  refs       jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX messages_channel_created_idx ON messages (channel_id, created_at, id);

-- One system message per (source message, task): a second `task.completed` for the same pair (a
-- re-published event with a new id, which the inbox cannot catch) is a no-op.
CREATE UNIQUE INDEX messages_system_once_idx ON messages (thread_of, task_urn) WHERE kind = 'system';
