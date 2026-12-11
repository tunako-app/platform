import { randomBytes } from 'node:crypto';
import { INBOX_CHANGED } from '@tunako/nest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openLive, rawId, startHub, type TestHub, waitFor } from './helpers';
import { baseTuples, CHANNEL_DIRECTION, CHANNEL_GENERAL, inChannel } from './people';

const id = randomBytes(4).toString('hex');
const urn = (app: string, type: string, n: string) => `urn:tunako:acme:${app}:${type}:${n}-${id}`;

describe('GET /api/live (real stack, real HTTP stream)', () => {
  let hub: TestHub;
  const opened: Array<() => void> = [];

  beforeAll(async () => {
    hub = await startHub({ LIVE_HEARTBEAT_MS: '150' });
    await hub.grant(baseTuples);
  });
  afterAll(async () => {
    for (const close of opened) close();
    await hub?.stop();
  });

  const connect = async (user: string) => {
    const c = await openLive(hub, user);
    opened.push(c.close);
    await waitFor(() => c.live.raw.includes(': connected'));
    return c.live;
  };
  const message = (messageUrn: string, channelUrn: string, extra = {}) =>
    hub.event('app.tunako.chat.message.created', messageUrn, {
      messageUrn,
      channelUrn,
      authorId: 'alice',
      text: 'hello',
      refs: [],
      ...extra,
    } as never);
  /** Publishes a message everybody may view and waits for it on `live`: what came before it has been judged. */
  const barrier = async (live: { events: Array<{ subject: string }> }) => {
    const m = urn('chat', 'message', `barrier-${randomBytes(3).toString('hex')}`);
    await hub.grant([inChannel(m, 'general')]);
    await hub.publish(message(m, CHANNEL_GENERAL));
    await waitFor(() => live.events.some((e) => e.subject === m));
  };

  it('refuses a request without a token', async () => {
    expect((await fetch(`${hub.url}/api/live`)).status).toBe(401);
  });

  it('sends {type, subject} only to the users who may view the subject', async () => {
    const [alice, bob, carol] = await Promise.all([connect('alice'), connect('bob'), connect('carol')]);
    const m = urn('chat', 'message', 'secret');
    await hub.grant([inChannel(m, 'direction')]); // alice and bob, not carol
    await hub.publish(message(m, CHANNEL_DIRECTION, { text: 'private words' }));
    await waitFor(() => alice.events.length === 1 && bob.events.length === 1);
    expect(alice.events).toEqual([{ type: 'app.tunako.chat.message.created', subject: m }]);
    expect(JSON.stringify(alice.events)).not.toContain('private words'); // never the payload
    await barrier(carol);
    expect(carol.events.map((e) => e.subject)).not.toContain(m);
    expect(carol.events).toHaveLength(1); // only the barrier
  });

  it('sends inbox.changed to the mentioned user only, after the item exists', async () => {
    const bob = await connect('bob');
    const alice = await connect('alice');
    const m = urn('chat', 'message', 'mention');
    await hub.grant([inChannel(m, 'direction')]);
    await hub.publish(message(m, CHANNEL_DIRECTION, { mentions: ['bob'] }));
    await waitFor(() => bob.events.some((e) => e.type === INBOX_CHANGED));
    expect(bob.events.filter((e) => e.type === INBOX_CHANGED)).toEqual([{ type: INBOX_CHANGED, subject: m }]);
    const inbox = await fetch(`${hub.url}/api/inbox`, {
      headers: { Authorization: `Bearer ${await hub.token('bob')}` },
    });
    expect(((await inbox.json()) as Array<{ urn: string }>).map((i) => i.urn)).toContain(m);
    expect(alice.events.some((e) => e.type === INBOX_CHANGED)).toBe(false);
  });

  it('forwards a .deleted event to a user who still may view the object', async () => {
    const bob = await connect('bob');
    const m = urn('chat', 'message', 'gone');
    await hub.grant([inChannel(m, 'general')]);
    await hub.publish(hub.event('app.tunako.chat.message.deleted' as never, m, {} as never));
    await waitFor(() =>
      bob.events.some((e) => e.type === 'app.tunako.chat.message.deleted' && e.subject === m),
    );
  });

  it('sends nothing for an app that is not enabled', async () => {
    const bob = await connect('bob');
    const t = urn('tasks', 'task', 'off');
    await hub.grant([{ user: 'organization:acme', relation: 'org', object: `task:${rawId(t)}` }]);
    const all = [...hub.cfg.enabledApps];
    hub.cfg.enabledApps = all.filter((a) => a !== 'tasks');
    try {
      await hub.publish(
        hub.event('app.tunako.tasks.task.created', t, {
          taskUrn: t,
          title: 'x',
          createdBy: 'alice',
          refs: [],
        } as never),
      );
      await barrier(bob);
      expect(bob.events.map((e) => e.subject)).not.toContain(t);
    } finally {
      hub.cfg.enabledApps = all;
    }
  });

  it('keeps the connection alive with a comment', async () => {
    const alice = await connect('alice');
    await waitFor(() => alice.raw.includes(': ping'));
  });

  it('serves every client from one NATS subscription', async () => {
    const { nc } = await hub.nats.ready();
    const subscribe = vi.spyOn(nc, 'subscribe');
    await Promise.all([connect('alice'), connect('bob'), connect('carol')]);
    expect(subscribe).not.toHaveBeenCalled();
    subscribe.mockRestore();
  });
});
