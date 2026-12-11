CREATE TABLE tasks (
  id           uuid PRIMARY KEY,
  title        text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  created_by   text NOT NULL,
  assignee_id  text,
  state        text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done')),
  source_urn   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  completed_by text
);
CREATE INDEX tasks_created_at_idx ON tasks (created_at DESC);
