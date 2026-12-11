import { randomUUID } from 'node:crypto';
import type { TunakoEvent } from '@tunako-poc/server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, harness } from './helpers';

const MSG = 'urn:tunako:acme:chat:message:7d3c2a10-1111-4222-8333-944455556666';

describe('Tasks API (real Postgres, NATS JetStream, OpenFGA)', () => {
  let h: Harness;
  let alice: string;
  let bob: string;
  let mallory: string; // authenticated, but in no organization tuple: may view nothing
  const http = () => request(h.app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const events = async (subject?: string) =>
    (
      await h.db.query<{ envelope: TunakoEvent }>(
        'SELECT envelope FROM outbox WHERE ($1::text IS NULL OR subject = $1) ORDER BY seq',
        [subject ?? null],
      )
    ).rows.map((r) => r.envelope);

  beforeAll(async () => {
    h = await harness();
    alice = await h.token('alice', 'Alice Martin');
    bob = await h.token('bob', 'Bob Durand');
    mallory = await h.token('mallory', 'Mallory');
  });
  afterAll(async () => {
    await h.teardown();
  });

  it('rejects a call without a token', async () => {
    await http().get('/api/tasks').expect(401);
  });

  describe('POST /api/tasks', () => {
    it('inserts the task, the created event with the source ref, and the org tuple', async () => {
      const res = await http()
        .post('/api/tasks')
        .set(as(alice))
        .send({ title: '  Reply to the supplier  ', assigneeId: 'bob', sourceUrn: MSG })
        .expect(201);
      const task = res.body;
      expect(task).toMatchObject({
        title: 'Reply to the supplier',
        state: 'open',
        createdBy: 'alice',
        assigneeId: 'bob',
        sourceUrn: MSG,
        completedAt: null,
        completedBy: null,
      });
      expect(task.urn).toBe(`urn:tunako:acme:tasks:task:${task.id}`);

      const [event] = await events(task.urn);
      expect(event).toMatchObject({
        type: 'app.tunako.tasks.task.created',
        subject: task.urn,
        source: 'urn:tunako:acme:tasks',
        tunakoactor: 'alice',
        tunakoorg: 'acme',
        data: {
          taskUrn: task.urn,
          title: 'Reply to the supplier',
          createdBy: 'alice',
          assigneeId: 'bob',
          sourceUrn: MSG,
          refs: [{ urn: MSG, rel: 'source' }],
        },
      });

      const fga = await h.fga.ready();
      const { tuples } = await fga.read({ object: `task:${task.id}` });
      expect(tuples.map((t) => t.key)).toEqual([
        expect.objectContaining({ user: 'organization:acme', relation: 'org', object: `task:${task.id}` }),
      ]);
    });

    it('works without assignee and source: empty refs', async () => {
      const task = (await http().post('/api/tasks').set(as(alice)).send({ title: 'Plain' }).expect(201)).body;
      expect(task.assigneeId).toBeNull();
      expect(task.sourceUrn).toBeNull();
      const [event] = await events(task.urn);
      expect(event.data.refs).toEqual([]);
      expect(event.data).not.toHaveProperty('sourceUrn');
    });

    it('stores dueOn, returns it, puts it in the created event, and shows it on the card', async () => {
      const task = (
        await http()
          .post('/api/tasks')
          .set(as(alice))
          .send({ title: 'Due soon', dueOn: '2026-12-17' })
          .expect(201)
      ).body;
      expect(task.dueOn).toBe('2026-12-17');
      const [event] = await events(task.urn);
      expect(event.data).toMatchObject({ dueOn: '2026-12-17' });
      expect((await http().get(`/api/tasks/${task.id}`).set(as(bob)).expect(200)).body.dueOn).toBe(
        '2026-12-17',
      );
      const card = await http().get('/api/refs/describe').query({ urn: task.urn }).set(as(bob)).expect(200);
      expect(card.body.subtitle).toBe('Open, due Thu 17 Dec');

      const plain = (await http().post('/api/tasks').set(as(alice)).send({ title: 'No date' }).expect(201))
        .body;
      expect(plain.dueOn).toBeNull();
      expect((await events(plain.urn))[0].data).not.toHaveProperty('dueOn');
    });

    it('relays the created event to JetStream', async () => {
      const { jsm } = await h.nats.ready();
      const before = (await jsm.streams.info(h.streamName)).state.messages;
      const n = await h.outbox.relayOnce();
      const after = (await jsm.streams.info(h.streamName)).state.messages;
      expect(n).toBeGreaterThan(0);
      expect(after - before).toBe(n);
    });

    it.each([
      ['a missing title', {}],
      ['an empty title', { title: '' }],
      ['a blank title', { title: '   ' }],
      ['a title of 201 characters', { title: 'x'.repeat(201) }],
      ['a non-string title', { title: 42 }],
      ['a sourceUrn that is not a URN', { title: 'ok', sourceUrn: 'http://example.com' }],
      ['a non-string assigneeId', { title: 'ok', assigneeId: 7 }],
      ['a dueOn that is not a date', { title: 'ok', dueOn: 'thursday' }],
      ['a dueOn that is not a real day', { title: 'ok', dueOn: '2026-02-30' }],
    ])('answers 400 for %s and stores nothing', async (_name, body) => {
      const before = (await h.db.query('SELECT count(*)::int AS n FROM tasks')).rows[0].n;
      const outboxBefore = (await h.db.query('SELECT count(*)::int AS n FROM outbox')).rows[0].n;
      const res = await http().post('/api/tasks').set(as(alice)).send(body).expect(400);
      expect(res.body.error).toBe('validation failed');
      expect((await h.db.query('SELECT count(*)::int AS n FROM tasks')).rows[0].n).toBe(before);
      expect((await h.db.query('SELECT count(*)::int AS n FROM outbox')).rows[0].n).toBe(outboxBefore);
    });

    it('accepts a title of exactly 200 characters', async () => {
      await http()
        .post('/api/tasks')
        .set(as(alice))
        .send({ title: 'y'.repeat(200) })
        .expect(201);
    });
  });

  describe('GET', () => {
    it('lists newest first for a member and nothing for an outsider; get is 403 for the outsider', async () => {
      const a = (await http().post('/api/tasks').set(as(alice)).send({ title: 'first listed' })).body;
      const b = (await http().post('/api/tasks').set(as(alice)).send({ title: 'second listed' })).body;
      const list = (await http().get('/api/tasks').set(as(bob)).expect(200)).body as Array<{ id: string }>;
      const ids = list.map((t) => t.id);
      expect(ids.indexOf(b.id)).toBeGreaterThanOrEqual(0);
      expect(ids.indexOf(b.id)).toBeLessThan(ids.indexOf(a.id));
      expect((await http().get('/api/tasks').set(as(mallory)).expect(200)).body).toEqual([]);
      expect((await http().get(`/api/tasks/${a.id}`).set(as(bob)).expect(200)).body.id).toBe(a.id);
      await http().get(`/api/tasks/${a.id}`).set(as(mallory)).expect(403);
    });

    it('answers 403 for an id nobody may view (no tuple) and 404 for a malformed id', async () => {
      await http().get(`/api/tasks/${randomUUID()}`).set(as(alice)).expect(403); // no tuple: indistinguishable
      await http().get('/api/tasks/not-a-uuid').set(as(alice)).expect(404);
    });
  });

  describe('POST /api/tasks/:id/complete', () => {
    it('completes once, emits exactly one event, and is idempotent', async () => {
      const task = (await http().post('/api/tasks').set(as(alice)).send({ title: 'Do it', sourceUrn: MSG }))
        .body;
      const first = await http().post(`/api/tasks/${task.id}/complete`).set(as(bob)).expect(200);
      expect(first.body).toMatchObject({ state: 'done', completedBy: 'bob', id: task.id });
      expect(first.body.completedAt).toEqual(expect.any(String));

      const done = (await events(task.urn)).filter((e) => e.type === 'app.tunako.tasks.task.completed');
      expect(done).toHaveLength(1);
      expect(done[0]).toMatchObject({
        tunakoactor: 'bob',
        data: {
          taskUrn: task.urn,
          title: 'Do it',
          completedBy: 'bob',
          sourceUrn: MSG,
          refs: [{ urn: MSG, rel: 'source' }],
        },
      });

      const second = await http().post(`/api/tasks/${task.id}/complete`).set(as(alice)).expect(200);
      expect(second.body).toEqual(first.body); // unchanged: still bob, same timestamp
      expect(
        (await events(task.urn)).filter((e) => e.type === 'app.tunako.tasks.task.completed'),
      ).toHaveLength(1);
    });

    it('emits once even for two concurrent completions', async () => {
      const task = (await http().post('/api/tasks').set(as(alice)).send({ title: 'Race' })).body;
      await Promise.all([
        http().post(`/api/tasks/${task.id}/complete`).set(as(alice)).expect(200),
        http().post(`/api/tasks/${task.id}/complete`).set(as(bob)).expect(200),
      ]);
      expect(
        (await events(task.urn)).filter((e) => e.type === 'app.tunako.tasks.task.completed'),
      ).toHaveLength(1);
    });

    it('answers 403 for a user who cannot view the task and leaves it open', async () => {
      const task = (await http().post('/api/tasks').set(as(alice)).send({ title: 'Not yours' })).body;
      await http().post(`/api/tasks/${task.id}/complete`).set(as(mallory)).expect(403);
      expect((await http().get(`/api/tasks/${task.id}`).set(as(alice))).body.state).toBe('open');
      expect((await events(task.urn)).map((e) => e.type)).toEqual(['app.tunako.tasks.task.created']);
    });

    it('answers 404 for a malformed id', async () => {
      await http().post('/api/tasks/nope/complete').set(as(alice)).expect(404);
    });
  });

  describe('GET /api/refs/describe', () => {
    it('200 with title, subtitle Open then Done, state and /r/<urn> url for a member', async () => {
      const task = (await http().post('/api/tasks').set(as(alice)).send({ title: 'Card me' })).body;
      const open = await http().get('/api/refs/describe').query({ urn: task.urn }).set(as(bob)).expect(200);
      expect(open.body).toEqual({
        urn: task.urn,
        app: 'tasks',
        type: 'task',
        title: 'Card me',
        subtitle: 'Open',
        state: 'open',
        url: `http://localhost:4102/r/${task.urn}`,
      });
      await http().post(`/api/tasks/${task.id}/complete`).set(as(bob)).expect(200);
      const done = await http().get('/api/refs/describe').query({ urn: task.urn }).set(as(bob)).expect(200);
      expect(done.body).toMatchObject({ subtitle: 'Done', state: 'done' });
    });

    it('403 {urn, restricted} with no title for a user who may not view it', async () => {
      const task = (await http().post('/api/tasks').set(as(alice)).send({ title: 'Secret title' })).body;
      const res = await http()
        .get('/api/refs/describe')
        .query({ urn: task.urn })
        .set(as(mallory))
        .expect(403);
      expect(res.body).toEqual({ urn: task.urn, restricted: true });
      expect(JSON.stringify(res.body)).not.toContain('Secret title');
    });

    it('404 {urn, missing} for a task that does not exist (a member may view it by org rule, but there is no row)', async () => {
      const id = randomUUID();
      const urn = `urn:tunako:acme:tasks:task:${id}`;
      // A tuple without a row: the member passes OpenFGA, then the database says it is gone.
      await h.fga.write([{ user: 'organization:acme', relation: 'org', object: `task:${id}` }]);
      const res = await http().get('/api/refs/describe').query({ urn }).set(as(bob)).expect(404);
      expect(res.body).toEqual({ urn, missing: true });
    });

    it('404 for another app URN, 400 for a bad one', async () => {
      await http().get('/api/refs/describe').query({ urn: MSG }).set(as(alice)).expect(404);
      await http().get('/api/refs/describe').query({ urn: 'nope' }).set(as(alice)).expect(400);
    });
  });
});
