import { randomBytes } from 'node:crypto';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Db } from '@tunako/nest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { docId } from '../src/meili';
import { Queries } from '../src/queries';
import { rawId, startHub, type TestHub, waitFor } from './helpers';
import { baseTuples, CHANNEL_DIRECTION, CHANNEL_GENERAL, inChannel } from './people';

const id = randomBytes(4).toString('hex');
const WORD = `zqx${id}`; // a token no other document contains
const urn = (app: string, type: string, n: string) => `urn:tunako:acme:${app}:${type}:${n}-${id}`;
const MSG = urn('chat', 'message', 'm1'); // in #direction
const MSG_GENERAL = urn('chat', 'message', 'm2'); // in #general
const TASK = urn('tasks', 'task', 't1');
const FILE = urn('drive', 'file', 'f1'); // owner alice, reader bob

describe('hub (real Postgres, JetStream, OpenFGA, Meilisearch)', () => {
  let hub: TestHub;
  let queries: Queries;

  beforeAll(async () => {
    hub = await startHub();
    queries = hub.app.get(Queries);
    await hub.grant([
      ...baseTuples,
      inChannel(MSG, 'direction'),
      inChannel(MSG_GENERAL, 'general'),
      { user: 'organization:acme', relation: 'org', object: `task:${rawId(TASK)}` },
      { user: 'user:alice', relation: 'owner', object: `file:${rawId(FILE)}` },
      { user: 'user:bob', relation: 'reader', object: `file:${rawId(FILE)}` },
    ]);
  });
  afterAll(() => hub?.stop());

  const message = (messageUrn: string, channelUrn: string, text: string, extra = {}) =>
    hub.event('app.tunako.chat.message.created', messageUrn, {
      messageUrn,
      channelUrn,
      authorId: 'alice',
      text,
      refs: [],
      ...extra,
    } as never);
  const task = (taskUrn: string, extra = {}) =>
    hub.event('app.tunako.tasks.task.created', taskUrn, {
      taskUrn,
      title: `${WORD} chase the paperwork`,
      createdBy: 'alice',
      refs: [],
      ...extra,
    } as never);
  const fileCreated = () =>
    hub.event('app.tunako.drive.file.created', FILE, {
      fileUrn: FILE,
      name: `notes ${id}.txt`,
      ownerId: 'alice',
      mimeType: 'text/plain',
      size: 10,
      textContent: `the ${WORD} contract text`,
      refs: [],
    } as never);
  const deleted = (subject: string, app: string, type: string) =>
    hub.event(`app.tunako.${app}.${type}.deleted` as never, subject, {} as never);

  it('records edges from refs and from a task sourceUrn, once even when it is also a ref', async () => {
    await hub.publish(
      message(MSG, CHANNEL_DIRECTION, `see ${FILE} ${WORD}`, { refs: [{ urn: FILE, rel: 'mentions' }] }),
    );
    await hub.publish(task(TASK, { sourceUrn: MSG, refs: [{ urn: FILE, rel: 'mentions' }] }));
    const T2 = urn('tasks', 'task', 't2');
    await hub.publish(task(T2, { sourceUrn: MSG, refs: [{ urn: MSG, rel: 'source' }] }));
    await hub.drained();
    const { rows } = await hub.app
      .get(Db)
      .query<{ from_urn: string; to_urn: string; rel: string }>('SELECT from_urn, to_urn, rel FROM edges');
    const edges = rows.map((r) => `${r.from_urn}>${r.to_urn}|${r.rel}`);
    expect(edges.sort()).toEqual(
      [
        `${MSG}>${FILE}|mentions`,
        `${TASK}>${FILE}|mentions`,
        `${TASK}>${MSG}|source`,
        `${T2}>${MSG}|source`,
      ].sort(),
    );
  });

  it('keeps one edge when the same event is delivered twice', async () => {
    const e = message(MSG_GENERAL, CHANNEL_GENERAL, `hello ${WORD} everyone`, {
      refs: [{ urn: FILE, rel: 'attachment' }],
    });
    await hub.publish(e, `${e.id}-a`);
    await hub.publish(e, `${e.id}-b`); // another JetStream message, same event id
    await hub.drained();
    const { rowCount } = await hub.app
      .get(Db)
      .query('SELECT 1 FROM edges WHERE from_urn = $1', [MSG_GENERAL]);
    expect(rowCount).toBe(1);
  });

  it('links: 400 for a bad URN, 403 when the user may not view the object, ends filtered per user', async () => {
    await expect(queries.links('bob', 'not-a-urn')).rejects.toBeInstanceOf(BadRequestException);
    await expect(queries.links('carol', FILE)).rejects.toBeInstanceOf(ForbiddenException);
    const bob = await queries.links('bob', FILE);
    expect(bob.incoming.map((e) => `${e.urn}|${e.rel}`).sort()).toEqual(
      [`${MSG}|mentions`, `${TASK}|mentions`, `${MSG_GENERAL}|attachment`].sort(),
    );
    // Carol sees the task but neither the file nor the #direction message it cites.
    expect((await queries.links('carol', TASK)).outgoing).toEqual([]);
    expect((await queries.links('bob', TASK)).outgoing.map((e) => e.urn).sort()).toEqual([FILE, MSG].sort());
  });

  it('search finds a message, a task and a file, and hides what the user cannot view', async () => {
    await hub.publish(fileCreated());
    await hub.drained();
    expect(await queries.search('bob', '')).toEqual([]);
    const bob = await queries.search('bob', WORD);
    expect(bob.map((h) => h.urn).sort()).toEqual([FILE, MSG, MSG_GENERAL, TASK].sort());
    expect(bob.find((h) => h.urn === FILE)?.snippet).toContain(`<mark>${WORD}</mark>`);
    expect((await queries.search('carol', WORD)).map((h) => h.urn).sort()).toEqual(
      [MSG_GENERAL, TASK].sort(),
    );
  });

  it('task.completed updates the state in the index', async () => {
    await hub.publish(
      hub.event(
        'app.tunako.tasks.task.completed',
        TASK,
        { taskUrn: TASK, title: `${WORD} chase the paperwork`, completedBy: 'bob', refs: [] } as never,
        'bob',
      ),
    );
    await hub.drained();
    expect((await hub.meili.index.getDocument(docId(TASK))).state).toBe('done');
  });

  describe('inbox ("For you")', () => {
    const M = urn('chat', 'message', 'm3'); // in #direction, which carol is not in
    const T = urn('tasks', 'task', 't3');

    it('a mention makes one item for each mentioned user who may see it, none for the author', async () => {
      const e = message(M, CHANNEL_DIRECTION, 'ping', { mentions: ['bob', 'carol', 'alice'] });
      await hub.publish(e);
      await hub.publish(e, `${e.id}-again`);
      await hub.drained();
      expect((await queries.inbox('bob')).filter((i) => i.urn === M)).toEqual([
        expect.objectContaining({ reason: 'mention', actorId: 'alice', read: false }),
      ]);
      expect((await queries.inbox('carol')).filter((i) => i.urn === M)).toEqual([]);
      expect((await queries.inbox('alice')).filter((i) => i.urn === M)).toEqual([]);
    });

    it('a task makes an item for its assignee unless they created it; newest first; read is per user', async () => {
      await hub.publish(task(T, { assigneeId: 'bob' }));
      await hub.publish(task(urn('tasks', 'task', 't4'), { assigneeId: 'alice' }));
      await hub.drained();
      expect((await queries.inbox('bob')).map((i) => i.urn)).toEqual([T, M]);
      expect(await queries.inbox('alice')).toEqual([]);
      await queries.markInboxRead('bob');
      expect((await queries.inbox('bob')).every((i) => i.read)).toBe(true);
    });
  });

  describe('a `.deleted` event', () => {
    it('removes the object from the graph, the index and the inbox', async () => {
      const M = urn('chat', 'message', 'm9');
      const T = urn('tasks', 'task', 't9');
      await hub.grant([
        inChannel(M, 'direction'),
        { user: 'organization:acme', relation: 'org', object: `task:${rawId(T)}` },
      ]);
      await hub.publish(
        message(M, CHANNEL_DIRECTION, `${WORD} doomed`, {
          mentions: ['bob'],
          refs: [{ urn: T, rel: 'mentions' }],
        }),
      );
      await hub.publish(task(T, { refs: [{ urn: FILE, rel: 'mentions' }] }));
      await hub.drained();
      expect((await queries.links('bob', T)).incoming.map((e) => e.urn)).toEqual([M]);
      expect((await queries.inbox('bob')).some((i) => i.urn === M)).toBe(true);
      expect((await queries.search('bob', 'doomed')).map((h) => h.urn)).toEqual([M]);

      // Deleting the task drops the edge M -> T (it was cited) and T -> FILE (it cited), and T's document.
      await hub.publish(deleted(T, 'tasks', 'task'));
      await hub.drained();
      expect((await queries.links('bob', M)).outgoing).toEqual([]);
      expect((await queries.links('bob', FILE)).incoming.map((e) => e.urn)).not.toContain(T);
      await expect(hub.meili.index.getDocument(docId(T))).rejects.toThrow();

      // Deleting the message drops its document and the inbox item it made.
      await hub.publish(deleted(M, 'chat', 'message'));
      await hub.drained();
      expect(await queries.search('bob', 'doomed')).toEqual([]);
      expect((await queries.inbox('bob')).some((i) => i.urn === M)).toBe(false);
    });
  });

  describe('phase 3: CRM accounts', () => {
    const ACCOUNT = urn('crm', 'account', 'a1'); // alice owns it, bob reads it, carol is outside the owning team
    const ACCOUNT_WORD = `vrd${id}`;
    const accountEvent = (type: 'created' | 'updated', extra: Record<string, unknown> = {}) =>
      hub.event(`app.tunako.crm.account.${type}` as never, ACCOUNT, {
        accountUrn: ACCOUNT,
        name: `Menuiserie ${ACCOUNT_WORD}`,
        ownerId: 'alice',
        siren: null,
        city: 'Lyon',
        refs: [],
        ...extra,
      } as never);

    beforeAll(() =>
      hub.grant([
        { user: 'user:alice', relation: 'owner', object: `account:${rawId(ACCOUNT)}` },
        { user: 'user:bob', relation: 'reader', object: `account:${rawId(ACCOUNT)}` },
      ]),
    );

    it('indexes an account for who may view it, follows a rename, and forgets it when it is deleted', async () => {
      await hub.publish(accountEvent('created'));
      await hub.drained();
      expect((await queries.search('alice', ACCOUNT_WORD)).map((h) => [h.urn, h.app, h.type])).toEqual([
        [ACCOUNT, 'crm', 'account'],
      ]);
      expect((await queries.search('bob', ACCOUNT_WORD)).map((h) => h.urn)).toEqual([ACCOUNT]);
      // Outside the owning team: OpenFGA says no, so the hit never reaches carol.
      expect(await queries.search('carol', ACCOUNT_WORD)).toEqual([]);

      await hub.publish(accountEvent('updated', { name: `Atelier ${ACCOUNT_WORD}`, siren: '552100554' }));
      await hub.drained();
      expect((await queries.search('alice', '552100554')).map((h) => h.title)).toEqual([
        `Atelier ${ACCOUNT_WORD}`,
      ]);

      await hub.publish(deleted(ACCOUNT, 'crm', 'account'));
      await hub.drained();
      expect(await queries.search('alice', ACCOUNT_WORD)).toEqual([]);
    });
  });

  describe('phase 2: Notes pages, reassigned tasks and encrypted conversations', () => {
    const SPACE = urn('notes', 'space', 's1'); // alice writes, bob reads, carol is outside
    const PAGE = urn('notes', 'page', 'p1');
    const NOTES_WORD = `ntw${id}`;
    const NEW_WORD = `zebra${id.split('').reverse().join('')}`; // nothing like NOTES_WORD, whatever typo Meilisearch forgives
    const pageEvent = (type: 'created' | 'updated', extra: Record<string, unknown> = {}) =>
      hub.event(`app.tunako.notes.page.${type}` as never, PAGE, {
        pageUrn: PAGE,
        spaceUrn: SPACE,
        title: `Compte rendu ${id}`,
        refs: [],
        ...(type === 'created'
          ? { kind: 'page', authorId: 'alice' }
          : { changed: ['content'], editorIds: ['alice'] }),
        ...extra,
      } as never);

    beforeAll(() =>
      hub.grant([
        { user: 'user:alice', relation: 'owner', object: `space:${rawId(SPACE)}` },
        { user: 'user:bob', relation: 'reader', object: `space:${rawId(SPACE)}` },
        {
          user: SPACE.replace(/^urn:tunako:acme:notes:space:/, 'space:'),
          relation: 'space',
          object: `page:${rawId(PAGE)}`,
        },
      ]),
    );

    it('indexes a page, keeps its text across an update that carries none, and hides it from who cannot view its space', async () => {
      await hub.publish(pageEvent('created', { textContent: `la réunion du ${NOTES_WORD}` }));
      await hub.drained();
      const bob = await queries.search('bob', NOTES_WORD);
      expect(bob).toEqual([expect.objectContaining({ urn: PAGE, app: 'notes', type: 'page' })]);
      expect(await queries.search('carol', NOTES_WORD)).toEqual([]);

      // A rename: the title changes, the text of the created event stays searchable.
      await hub.publish(pageEvent('updated', { title: `Titre ${id} revu`, changed: ['title'] }));
      await hub.drained();
      expect((await queries.search('bob', NOTES_WORD)).map((h) => h.title)).toEqual([`Titre ${id} revu`]);
      // New text replaces the old.
      await hub.publish(pageEvent('updated', { textContent: `autre ${NEW_WORD}` }));
      await hub.drained();
      expect((await queries.search('bob', NEW_WORD)).map((h) => h.urn)).toEqual([PAGE]);
      expect(await queries.search('bob', NOTES_WORD)).toEqual([]);
    });

    it('makes a mention item for each user the update names who may view the space, never the editor', async () => {
      await hub.publish(
        pageEvent('updated', { mentions: ['bob', 'carol', 'alice'], textContent: `autre ${NEW_WORD}` }),
      );
      await hub.drained();
      expect((await queries.inbox('bob')).filter((i) => i.urn === PAGE)).toEqual([
        expect.objectContaining({ reason: 'mention', actorId: 'alice' }),
      ]);
      expect((await queries.inbox('carol')).some((i) => i.urn === PAGE)).toBe(false);
      expect((await queries.inbox('alice')).some((i) => i.urn === PAGE)).toBe(false);
    });

    it('removes a trashed page from the search and brings it back, by its title, when it is restored', async () => {
      const trash = (type: 'trashed' | 'restored') =>
        hub.event(`app.tunako.notes.page.${type}` as never, PAGE, {
          pageUrn: PAGE,
          spaceUrn: SPACE,
          title: `Titre ${id} revu`,
          actorId: 'alice',
          descendants: 0,
          refs: [],
        } as never);
      await hub.publish(trash('trashed'));
      await hub.drained();
      expect(await queries.search('bob', NEW_WORD)).toEqual([]);
      await hub.publish(trash('restored'));
      await hub.drained();
      expect((await queries.search('bob', `Titre ${id} revu`)).map((h) => h.urn)).toEqual([PAGE]);
    });

    const T5 = urn('tasks', 'task', 't5');
    const assigned = (assigneeId: string, assignedBy: string, reason: string) =>
      hub.event('app.tunako.tasks.task.assigned', T5, {
        taskUrn: T5,
        title: 'Reprendre le dossier',
        assigneeId,
        assignedBy,
        reason,
        refs: [],
      } as never);

    it('makes an item for the new assignee of a task handed over, not for creation nor for a self-assignment', async () => {
      await hub.publish(assigned('carol', 'system', 'creation'));
      await hub.publish(assigned('bob', 'bob', 'manual'));
      await hub.drained();
      expect((await queries.inbox('carol')).some((i) => i.urn === T5)).toBe(false);
      expect((await queries.inbox('bob')).some((i) => i.urn === T5)).toBe(false);
      await hub.publish(assigned('carol', 'system', 'departure'));
      await hub.drained();
      expect((await queries.inbox('carol')).filter((i) => i.urn === T5)).toEqual([
        expect.objectContaining({ reason: 'assigned', actorId: 'system', read: false }),
      ]);
    });

    const CONV = urn('chat', 'conversation', 'c1');
    const notified = (senderId: string, recipientIds: string[], seq: number) =>
      hub.event('app.tunako.chat.conversation.notified', CONV, {
        conversationUrn: CONV,
        senderId,
        recipientIds,
        seq,
        refs: [],
      } as never);

    it('makes one unread item per recipient of an encrypted message, raised again by the next one', async () => {
      await hub.publish(notified('alice', ['bob', 'carol'], 1));
      await hub.drained();
      const item = async (u: string) => (await queries.inbox(u)).filter((i) => i.urn === CONV);
      expect(await item('bob')).toEqual([
        expect.objectContaining({ reason: 'message', actorId: 'alice', read: false }),
      ]);
      expect(await item('carol')).toHaveLength(1);
      expect(await item('alice')).toEqual([]);

      await queries.markInboxRead('bob');
      expect((await item('bob'))[0].read).toBe(true);
      // The answer is a new message for alice, and a second one for bob: one item, unread again, from carol.
      await hub.publish(notified('carol', ['alice', 'bob'], 2));
      await hub.drained();
      expect(await item('bob')).toEqual([expect.objectContaining({ actorId: 'carol', read: false })]);
      expect(await item('alice')).toHaveLength(1);
    });
  });

  describe('an app that is not enabled', () => {
    it('is dropped from search, links and inbox, and comes back when enabled', async () => {
      const all = [...hub.cfg.enabledApps];
      const T = urn('tasks', 'task', 't3'); // assigned to bob in the inbox test above
      expect((await queries.search('bob', WORD)).some((h) => h.app === 'tasks')).toBe(true);

      hub.cfg.enabledApps = all.filter((a) => a !== 'tasks'); // Apps reads the live config
      try {
        expect((await queries.search('bob', WORD)).map((h) => h.app)).not.toContain('tasks');
        expect((await queries.links('bob', FILE)).incoming.map((e) => e.urn)).toEqual(
          [MSG, MSG_GENERAL].sort(),
        );
        expect(await queries.links('bob', TASK)).toEqual({ outgoing: [], incoming: [] });
        expect((await queries.inbox('bob')).some((i) => i.urn === T)).toBe(false);
      } finally {
        hub.cfg.enabledApps = all;
      }
      expect((await queries.search('bob', WORD)).some((h) => h.app === 'tasks')).toBe(true);
      expect((await queries.inbox('bob')).some((i) => i.urn === T)).toBe(true);
    });
  });

  describe('a revoked token', () => {
    it('is refused by search, even though it has not expired', async () => {
      const BOB = 'urn:tunako:acme:id:user:bob';
      const issuedBefore = await hub.token('bob', Math.floor(Date.now() / 1000) - 60);
      const search = (token: string) =>
        fetch(`${hub.url}/api/search?q=${WORD}`, { headers: { Authorization: `Bearer ${token}` } });
      const before = await search(issuedBefore);
      expect(before.status).toBe(200);
      expect((await before.json()).length).toBeGreaterThan(0);

      await hub.publish(
        hub.event('app.tunako.id.user.disabled', BOB, { userUrn: BOB, userId: 'bob', refs: [] } as never),
      );
      await waitFor(async () => (await search(issuedBefore)).status === 401);
      expect(await (await search(issuedBefore)).text()).toContain('token revoked');
      // Someone else is untouched, and bob once enabled again signs in with a newer token.
      expect((await search(await hub.token('carol'))).status).toBe(200);
      expect((await search(await hub.token('bob', Math.floor(Date.now() / 1000) + 10))).status).toBe(200);
    });
  });
});
