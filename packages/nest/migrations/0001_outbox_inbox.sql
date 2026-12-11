-- Transactional outbox: a service inserts the event here in the same transaction as the change;
-- the relay publishes it to JetStream (Nats-Msg-Id = id) and stamps sent_at.
CREATE TABLE IF NOT EXISTS outbox (
  seq        bigserial PRIMARY KEY,
  id         uuid NOT NULL UNIQUE,
  type       text NOT NULL,
  subject    text NOT NULL,
  envelope   jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at    timestamptz
);
CREATE INDEX IF NOT EXISTS outbox_unsent ON outbox (seq) WHERE sent_at IS NULL;

-- Consumer inbox: one row per (consumer, event id). A redelivery finds its row and is acknowledged
-- without running the handler again.
CREATE TABLE IF NOT EXISTS inbox (
  consumer    text NOT NULL,
  event_id    uuid NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer, event_id)
);
