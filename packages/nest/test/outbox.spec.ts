import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, harness } from './helpers';

const TASK = 'urn:tunako:acme:tasks:task:t1';

describe('outbox relay (real Postgres + NATS JetStream)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.teardown();
  });

  const streamMessages = async () => {
    const { jsm } = await h.nats.ready();
    return (await jsm.streams.info(h.cfg.natsStream)).state.messages;
  };

  it('publishes an event once and marks it sent', async () => {
    const event = await h.db.tx((c) =>
      h.outbox.add(
        c,
        'app.tunako.tasks.task.completed',
        TASK,
        { taskUrn: TASK, title: 'x', completedBy: 'alice', refs: [] },
        'alice',
      ),
    );
    const before = await h.db.query('SELECT sent_at FROM outbox WHERE id = $1', [event.id]);
    expect(before.rows[0].sent_at).toBeNull();

    expect(await h.outbox.relayOnce()).toBe(1);
    const after = await h.db.query('SELECT sent_at FROM outbox WHERE id = $1', [event.id]);
    expect(after.rows[0].sent_at).not.toBeNull();
    expect(await streamMessages()).toBe(1);

    // nothing left to publish
    expect(await h.outbox.relayOnce()).toBe(0);
    expect(await streamMessages()).toBe(1);
  });

  it('a republish of the same event id is dropped by JetStream (Nats-Msg-Id dedupe)', async () => {
    await h.db.query('UPDATE outbox SET sent_at = NULL');
    expect(await h.outbox.relayOnce()).toBe(1); // "published" again...
    expect(await streamMessages()).toBe(1); // ...but the stream still holds one message
  });

  it('rejects an invalid event before it reaches the outbox', async () => {
    await expect(
      h.db.tx((c) =>
        h.outbox.add(
          c,
          'app.tunako.tasks.task.completed',
          TASK,
          { taskUrn: TASK, refs: [] } as never,
          'alice',
        ),
      ),
    ).rejects.toThrow(/invalid event/);
    const { rows } = await h.db.query('SELECT count(*)::int AS n FROM outbox');
    expect(rows[0].n).toBe(1);
  });

  it('does not store the event when the surrounding transaction rolls back', async () => {
    await expect(
      h.db.tx(async (c) => {
        await h.outbox.add(c, 'app.tunako.tasks.task.completed', TASK, {
          taskUrn: TASK,
          title: 'y',
          completedBy: 'bob',
          refs: [],
        });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const { rows } = await h.db.query('SELECT count(*)::int AS n FROM outbox');
    expect(rows[0].n).toBe(1);
  });
});
