import { isDeletedEvent, type TunakoEvent } from '@tunako/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, harness, waitFor } from './helpers';

const MSG = 'urn:tunako:acme:chat:message:m1';

describe('.deleted events (real Postgres + NATS JetStream)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness(); // the service is `chat`
  });
  afterAll(async () => {
    await h.teardown();
  });

  it('announces the deletion of an own object and a consumer receives it', async () => {
    const seen: TunakoEvent[] = [];
    await h.events.subscribe({
      durable: 'test-deleted',
      subjects: [`${h.cfg.natsSubjectPrefix}.*.*.deleted`],
      handler: async (event) => {
        seen.push(event);
      },
    });
    const event = await h.db.tx((c) => h.outbox.addDeleted(c, MSG, 'alice'));
    expect(event.type).toBe('app.tunako.chat.message.deleted');
    expect(event.subject).toBe(MSG);
    expect(await h.outbox.relayOnce()).toBe(1);

    await waitFor(() => seen.length === 1);
    expect(isDeletedEvent(seen[0])).toBe(true);
    expect(seen[0].subject).toBe(MSG);
    expect(seen[0].tunakoactor).toBe('alice');
  });

  it("refuses to announce the deletion of another app's object", async () => {
    await expect(h.db.tx((c) => h.outbox.addDeleted(c, 'urn:tunako:acme:drive:file:f1'))).rejects.toThrow(
      /not its object/,
    );
  });
});
