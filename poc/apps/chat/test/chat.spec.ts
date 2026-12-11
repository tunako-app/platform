import { randomUUID } from 'node:crypto';
import { buildEvent, Nats, subjectForType } from '@tunako-poc/server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type ChatHarness, chatHarness, waitFor } from './harness';

const TASK = 'urn:tunako:acme:tasks:task:t-1';

describe('chat (real Postgres, JetStream and OpenFGA, throwaway)', () => {
  let h: ChatHarness;
  let alice: string;
  let bob: string;
  let carol: string;
  const http = () => request(h.app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    h = await chatHarness();
    [alice, bob, carol] = await Promise.all([h.token('alice'), h.token('bob'), h.token('carol')]);
  });
  afterAll(async () => {
    await h.teardown();
  });

  const post = (token: string, channel: string, text: string) =>
    http().post(`/api/channels/${channel}/messages`).set(as(token)).send({ text });

  it('rejects a request without a token', async () => {
    await http().get('/api/channels').expect(401);
  });

  it('lists only the channels the user is a member of', async () => {
    const a = await http().get('/api/channels').set(as(alice)).expect(200);
    expect(a.body.map((c: { id: string }) => c.id)).toEqual(['general', 'direction']);
    expect(a.body[0]).toEqual({
      id: 'general',
      urn: 'urn:tunako:acme:chat:channel:general',
      name: 'general',
    });
    const c = await http().get('/api/channels').set(as(carol)).expect(200);
    expect(c.body.map((x: { id: string }) => x.id)).toEqual(['general']);
  });

  it('publishes the users mentioned with <@id> (once each) on message.created', async () => {
    const res = await post(alice, 'general', 'hi <@bob> and <@carol>, again <@bob>').expect(201);
    const { rows } = await h.db.query('SELECT envelope FROM outbox WHERE subject = $1', [res.body.urn]);
    expect(rows[0].envelope.data.mentions).toEqual(['bob', 'carol']);
    const plain = await post(alice, 'general', 'no one here').expect(201);
    const { rows: r2 } = await h.db.query('SELECT envelope FROM outbox WHERE subject = $1', [plain.body.urn]);
    expect(r2[0].envelope.data.mentions).toEqual([]);
  });

  it('a message card shows @id, not the stored <@id> token', async () => {
    const msg = (await post(alice, 'general', 'ping <@bob> now').expect(201)).body;
    const card = await http().get('/api/refs/describe').query({ urn: msg.urn }).set(as(bob)).expect(200);
    expect(card.body.title).toBe('ping @bob now');
    expect(card.body.preview).toBe('ping @bob now');
  });

  it('posting a message writes the row, the message.created event (actor = the user) and the tuple', async () => {
    const text = `see ${TASK} and http://localhost:4103/files/abc123 and http://localhost:4102/r/${TASK}`;
    const res = await post(alice, 'general', text).expect(201);
    const msg = res.body;
    expect(msg.urn).toBe(`urn:tunako:acme:chat:message:${msg.id}`);
    expect(msg.authorId).toBe('alice');
    expect(msg.kind).toBe('user');
    expect(msg.refs).toEqual([TASK, 'urn:tunako:acme:drive:file:abc123']);

    const { rows } = await h.db.query('SELECT envelope FROM outbox WHERE subject = $1', [msg.urn]);
    expect(rows).toHaveLength(1);
    const env = rows[0].envelope;
    expect(env.type).toBe('app.tunako.chat.message.created');
    expect(env.tunakoactor).toBe('alice');
    expect(env.data).toMatchObject({
      messageUrn: msg.urn,
      channelUrn: 'urn:tunako:acme:chat:channel:general',
      authorId: 'alice',
      text,
    });
    expect(env.data.refs).toEqual([
      { urn: TASK, rel: 'mentions' },
      { urn: 'urn:tunako:acme:drive:file:abc123', rel: 'mentions' },
    ]);

    // The tuple: channel:general --channel--> message:<id>, so a member of general may view it.
    const { allowed } = await h.fga.check({
      user: 'user:carol',
      relation: 'viewer',
      object: `message:${msg.id}`,
    });
    expect(allowed).toBe(true);

    const list = await http().get('/api/channels/general/messages').set(as(bob)).expect(200);
    expect(list.body.map((m: { id: string }) => m.id)).toContain(msg.id);
  });

  it('a message of #direction is a viewer-less object for carol', async () => {
    const res = await post(alice, 'direction', 'budget talk').expect(201);
    const { allowed } = await h.fga.check({
      user: 'user:carol',
      relation: 'viewer',
      object: `message:${res.body.id}`,
    });
    expect(allowed).toBe(false);
  });

  it('answers 403 to a non-member, for reading and for posting, and writes nothing', async () => {
    const before = (
      await h.db.query("SELECT count(*)::int AS n FROM messages WHERE channel_id = 'direction'")
    ).rows[0].n;
    await http().get('/api/channels/direction/messages').set(as(carol)).expect(403);
    await post(carol, 'direction', 'let me in').expect(403);
    const after = (await h.db.query("SELECT count(*)::int AS n FROM messages WHERE channel_id = 'direction'"))
      .rows[0].n;
    expect(after).toBe(before);
    await post(carol, 'general', '   ').expect(400);
  });

  it('task.completed posts exactly one system message, even when the event is delivered twice', async () => {
    const src = (await post(alice, 'direction', 'Prepare the budget')).body;
    const nats = h.app.get(Nats);
    const { js } = await nats.ready();
    const event = buildEvent({
      org: 'acme',
      app: 'tasks',
      type: 'app.tunako.tasks.task.completed',
      subject: TASK,
      actor: 'bob',
      data: { taskUrn: TASK, title: 'Prepare the budget', completedBy: 'bob', sourceUrn: src.urn, refs: [] },
    });
    const subject = subjectForType(event.type, h.subjectPrefix);
    await js.publish(subject, JSON.stringify(event), { msgID: randomUUID() });
    await js.publish(subject, JSON.stringify(event), { msgID: randomUUID() }); // same event id: a redelivery
    // A sentinel (another event, ignored by chat) lets us know the duplicates were consumed: the stream is ordered.
    const ignored = buildEvent({
      org: 'acme',
      app: 'tasks',
      type: 'app.tunako.tasks.task.completed',
      subject: TASK,
      actor: 'bob',
      data: {
        taskUrn: TASK,
        title: 'other',
        completedBy: 'bob',
        sourceUrn: 'urn:tunako:acme:drive:file:f1',
        refs: [],
      },
    });
    await js.publish(subject, JSON.stringify(ignored), { msgID: ignored.id });
    await waitFor(async () => {
      const { rows } = await h.db.query('SELECT 1 FROM inbox WHERE event_id = $1', [ignored.id]);
      return rows.length === 1;
    });

    const { rows } = await h.db.query("SELECT * FROM messages WHERE kind = 'system' AND thread_of = $1", [
      src.urn,
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      channel_id: 'direction',
      author_id: 'bob',
      text: 'completed a task',
      task_urn: TASK,
      thread_of: src.urn,
    });

    // Its own message.created event carries the task URN, in the same transaction as the row.
    const ev = await h.db.query('SELECT envelope FROM outbox WHERE subject = $1', [
      `urn:tunako:acme:chat:message:${rows[0].id}`,
    ]);
    expect(ev.rows).toHaveLength(1);
    expect(ev.rows[0].envelope.tunakoactor).toBe('bob');
    expect(ev.rows[0].envelope.data.threadOf).toBe(src.urn);
    expect(ev.rows[0].envelope.data.refs).toEqual([{ urn: TASK, rel: 'mentions' }]);

    // Its tuple was written, so alice may view it and carol may not.
    const check = (user: string) =>
      h.fga.check({ user: `user:${user}`, relation: 'viewer', object: `message:${rows[0].id}` });
    expect((await check('alice')).allowed).toBe(true);
    expect((await check('carol')).allowed).toBe(false);

    const list = await http().get('/api/channels/direction/messages').set(as(alice)).expect(200);
    const sys = list.body.filter((m: { kind: string }) => m.kind === 'system');
    expect(sys).toHaveLength(1);
    expect(sys[0].taskUrn).toBe(TASK);
    expect(sys[0].threadOf).toBe(src.urn);
  });

  it('a task whose source is not a chat message is ignored', async () => {
    const before = (await h.db.query('SELECT count(*)::int AS n FROM messages')).rows[0].n;
    const { js } = await h.app.get(Nats).ready();
    const e = buildEvent({
      org: 'acme',
      app: 'tasks',
      type: 'app.tunako.tasks.task.completed',
      subject: 'urn:tunako:acme:tasks:task:t-2',
      actor: 'bob',
      data: {
        taskUrn: 'urn:tunako:acme:tasks:task:t-2',
        title: 'no source',
        completedBy: 'bob',
        refs: [],
      },
    });
    await js.publish(subjectForType(e.type, h.subjectPrefix), JSON.stringify(e), { msgID: e.id });
    await waitFor(
      async () => (await h.db.query('SELECT 1 FROM inbox WHERE event_id = $1', [e.id])).rowCount === 1,
    );
    expect((await h.db.query('SELECT count(*)::int AS n FROM messages')).rows[0].n).toBe(before);
  });

  it('GET /messages/:id gives the message to a member and 403 to a non-member', async () => {
    const m = (await post(alice, 'direction', 'find me')).body;
    const ok = await http().get(`/api/messages/${m.id}`).set(as(bob)).expect(200);
    expect(ok.body.channelId).toBe('direction');
    await http().get(`/api/messages/${m.id}`).set(as(carol)).expect(403);
    await http().get(`/api/messages/${randomUUID()}`).set(as(alice)).expect(404);
  });

  describe('card endpoint', () => {
    it('200 for a member (message and channel), 403 restricted for a non-member, 404 for an unknown id', async () => {
      const m = (await post(alice, 'direction', 'Secret: the plan is X')).body;
      const card = await http()
        .get(`/api/refs/describe?urn=${encodeURIComponent(m.urn)}`)
        .set(as(bob))
        .expect(200);
      expect(card.body).toMatchObject({
        urn: m.urn,
        app: 'chat',
        type: 'message',
        title: 'Secret: the plan is X',
        subtitle: '#direction',
        preview: 'Secret: the plan is X',
        url: `http://localhost:4101/r/${m.urn}`,
      });

      const denied = await http()
        .get(`/api/refs/describe?urn=${encodeURIComponent(m.urn)}`)
        .set(as(carol))
        .expect(403);
      expect(denied.body).toEqual({ urn: m.urn, restricted: true });
      expect(JSON.stringify(denied.body)).not.toContain('plan');

      const ch = await http()
        .get(`/api/refs/describe?urn=${encodeURIComponent('urn:tunako:acme:chat:channel:direction')}`)
        .set(as(alice))
        .expect(200);
      expect(ch.body).toMatchObject({ type: 'channel', title: '#direction' });
      await http()
        .get(`/api/refs/describe?urn=${encodeURIComponent('urn:tunako:acme:chat:channel:direction')}`)
        .set(as(carol))
        .expect(403);

      const missing = `urn:tunako:acme:chat:message:${randomUUID()}`;
      await http()
        .get(`/api/refs/describe?urn=${encodeURIComponent(missing)}`)
        .set(as(alice))
        .expect(404);
    });

    it('truncates the title to 80 characters', async () => {
      const long = 'x'.repeat(200);
      const m = (await post(alice, 'general', long)).body;
      const card = await http()
        .get(`/api/refs/describe?urn=${encodeURIComponent(m.urn)}`)
        .set(as(carol))
        .expect(200);
      expect(card.body.title).toHaveLength(80);
      expect(card.body.preview).toHaveLength(200);
    });
  });
});
