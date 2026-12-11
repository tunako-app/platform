import type { TunakoEvent } from '@tunako/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apps } from '../src/apps';
import { Events } from '../src/consumer';
import { type Harness, harness, waitFor } from './helpers';

const TASK = 'urn:tunako:acme:tasks:task:t1';

describe('a disabled app consumes nothing, then catches up when enabled (real Postgres + NATS)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness(); // service `chat`, every app enabled
  });
  afterAll(async () => {
    await h.teardown();
  });

  const subscribeOptions = (seen: string[]) => ({
    durable: 'chat-task-completed',
    subjects: ['app.tunako.tasks.task.completed'],
    handler: async (event: TunakoEvent) => {
      seen.push(event.id);
    },
  });

  it('creates no durable consumer while disabled, and replays the stream once enabled', async () => {
    const off = { ...h.cfg, enabledApps: ['id' as const] };
    const disabled = new Events(h.db, h.nats, new Apps(off), off);
    const seenWhileOff: string[] = [];
    await disabled.subscribe(subscribeOptions(seenWhileOff));

    const first = await h.db.tx((c) =>
      h.outbox.add(c, 'app.tunako.tasks.task.completed', TASK, {
        taskUrn: TASK,
        title: 'done while chat was off',
        completedBy: 'bob',
        refs: [],
      }),
    );
    await h.outbox.relayOnce();

    const { jsm } = await h.nats.ready();
    await expect(jsm.consumers.info(h.cfg.natsStream, 'chat-task-completed')).rejects.toThrow();
    expect(seenWhileOff).toEqual([]);

    const seen: string[] = [];
    await h.events.subscribe(subscribeOptions(seen));
    await waitFor(() => seen.length === 1);
    expect(seen).toEqual([first.id]);
  });
});
