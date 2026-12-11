import { randomUUID } from 'node:crypto';
import type { TunakoEvent } from '@tunako-poc/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildEvent, subjectForType } from '../src/events';
import { type Harness, harness, waitFor } from './helpers';

const TASK = 'urn:tunako:acme:tasks:task:t1';

describe('consumer inbox dedupe (real Postgres + NATS JetStream)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.teardown();
  });

  it('runs the handler once when the same event is delivered twice', async () => {
    const seen: string[] = [];
    await h.events.subscribe({
      durable: 'test-dedupe',
      subjects: ['app.tunako.tasks.task.completed'],
      handler: async (event: TunakoEvent) => {
        seen.push(event.id);
      },
    });
    const { js } = await h.nats.ready();
    const event = buildEvent({
      org: 'acme',
      app: 'tasks',
      type: 'app.tunako.tasks.task.completed',
      subject: TASK,
      actor: 'alice',
      data: { taskUrn: TASK, title: 'x', completedBy: 'alice', refs: [] },
    });
    const subject = subjectForType(event.type, h.cfg.natsSubjectPrefix);
    // Two distinct JetStream messages (different Nats-Msg-Id) carrying the SAME event id: a redelivery.
    await js.publish(subject, JSON.stringify(event), { msgID: randomUUID() });
    await js.publish(subject, JSON.stringify(event), { msgID: randomUUID() });

    await waitFor(async () => {
      const { jsm } = await h.nats.ready();
      const info = await jsm.consumers.info(h.cfg.natsStream, 'test-dedupe');
      return info.num_pending === 0 && info.num_ack_pending === 0 && info.delivered.stream_seq >= 2;
    });
    expect(seen).toEqual([event.id]);
    const { rows } = await h.db.query('SELECT count(*)::int AS n FROM inbox WHERE consumer = $1', [
      'test-dedupe',
    ]);
    expect(rows[0].n).toBe(1);
  });

  it('drops an invalid event without crashing the consumer, then keeps working', async () => {
    const seen: string[] = [];
    await h.events.subscribe({
      durable: 'test-invalid',
      subjects: ['app.tunako.tasks.task.created'],
      handler: async (event) => {
        seen.push(event.id);
      },
    });
    const { js } = await h.nats.ready();
    const subject = subjectForType('app.tunako.tasks.task.created', h.cfg.natsSubjectPrefix);
    await js.publish(subject, JSON.stringify({ specversion: '1.0', nope: true }), { msgID: randomUUID() });
    await js.publish(subject, 'not json at all', { msgID: randomUUID() });
    const good = buildEvent({
      org: 'acme',
      app: 'tasks',
      type: 'app.tunako.tasks.task.created',
      subject: TASK,
      actor: 'bob',
      data: { taskUrn: TASK, title: 'z', createdBy: 'bob', refs: [] },
    });
    await js.publish(subject, JSON.stringify(good), { msgID: good.id });
    await waitFor(() => seen.includes(good.id));
    expect(seen).toEqual([good.id]);
  });

  it('rolls back and redelivers when the handler throws', async () => {
    let attempts = 0;
    await h.events.subscribe({
      durable: 'test-retry',
      subjects: ['app.tunako.drive.file.shared'],
      handler: async () => {
        attempts++;
        if (attempts === 1) throw new Error('first attempt fails');
      },
    });
    const { js } = await h.nats.ready();
    const file = 'urn:tunako:acme:drive:file:f1';
    const event = buildEvent({
      org: 'acme',
      app: 'drive',
      type: 'app.tunako.drive.file.shared',
      subject: file,
      actor: 'alice',
      data: { fileUrn: file, userId: 'bob', refs: [] },
    });
    await js.publish(subjectForType(event.type, h.cfg.natsSubjectPrefix), JSON.stringify(event), {
      msgID: event.id,
    });
    await waitFor(() => attempts >= 2, 15_000);
    expect(attempts).toBe(2);
  });
});
