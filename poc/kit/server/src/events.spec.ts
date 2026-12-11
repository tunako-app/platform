import { randomUUID } from 'node:crypto';
import { validateEvent } from '@tunako-poc/contracts';
import { describe, expect, it } from 'vitest';
import { buildEvent, subjectForType } from './events';

const TASK = 'urn:tunako:acme:tasks:task:t1';
const MSG = 'urn:tunako:acme:chat:message:m1';

const valid = () =>
  buildEvent({
    org: 'acme',
    app: 'tasks',
    type: 'app.tunako.tasks.task.completed',
    subject: TASK,
    actor: 'alice',
    data: {
      taskUrn: TASK,
      title: 'Write the brief',
      completedBy: 'alice',
      sourceUrn: MSG,
      refs: [{ urn: MSG, rel: 'source' }],
    },
  });

describe('event envelope validation', () => {
  it('accepts a well-formed event', () => {
    const r = validateEvent(valid());
    expect(r.ok).toBe(true);
  });

  it('accepts one event of each type', () => {
    const FILE = 'urn:tunako:acme:drive:file:f1';
    const CH = 'urn:tunako:acme:chat:channel:general';
    const events = [
      buildEvent({
        org: 'acme',
        app: 'chat',
        type: 'app.tunako.chat.message.created',
        subject: MSG,
        actor: 'alice',
        data: { messageUrn: MSG, channelUrn: CH, authorId: 'alice', text: 'hi', refs: [] },
      }),
      buildEvent({
        org: 'acme',
        app: 'tasks',
        type: 'app.tunako.tasks.task.created',
        subject: TASK,
        actor: 'alice',
        data: {
          taskUrn: TASK,
          title: 't',
          createdBy: 'alice',
          sourceUrn: MSG,
          refs: [{ urn: MSG, rel: 'source' }],
        },
      }),
      valid(),
      buildEvent({
        org: 'acme',
        app: 'drive',
        type: 'app.tunako.drive.file.created',
        subject: FILE,
        actor: 'alice',
        data: {
          fileUrn: FILE,
          name: 'a.txt',
          ownerId: 'alice',
          mimeType: 'text/plain',
          size: 3,
          textContent: 'abc',
          refs: [],
        },
      }),
      buildEvent({
        org: 'acme',
        app: 'drive',
        type: 'app.tunako.drive.file.shared',
        subject: FILE,
        actor: 'alice',
        data: { fileUrn: FILE, userId: 'bob', refs: [] },
      }),
    ];
    for (const e of events) expect(validateEvent(e)).toMatchObject({ ok: true });
  });

  it('rejects a bad envelope field', () => {
    const r = validateEvent({ ...valid(), specversion: '0.3' });
    expect(r.ok).toBe(false);
    const r2 = validateEvent({ ...valid(), id: 'not-a-uuid' });
    expect(r2.ok).toBe(false);
    const r3 = validateEvent({ ...valid(), type: 'app.tunako.chat.message.deleted' });
    expect(r3.ok).toBe(false);
    const { tunakoactor, ...noActor } = valid();
    expect(validateEvent(noActor).ok).toBe(false);
  });

  it('rejects data that does not match the schema of its type', () => {
    const e = valid();
    const missing = validateEvent({ ...e, data: { taskUrn: TASK, title: 'x', refs: [] } });
    expect(missing).toMatchObject({ ok: false });
    if (!missing.ok) expect(missing.errors.join(' ')).toMatch(/completedBy/);
    expect(validateEvent({ ...e, data: { ...e.data, refs: [{ urn: MSG, rel: 'friend' }] } }).ok).toBe(false);
    expect(validateEvent({ ...e, data: { ...e.data, refs: undefined } }).ok).toBe(false);
    expect(validateEvent({ ...e, data: { ...e.data, extra: 1 } }).ok).toBe(false);
  });

  it('rejects non-objects without throwing', () => {
    for (const junk of [null, undefined, 'x', 42, []]) expect(validateEvent(junk).ok).toBe(false);
  });

  it('builds the subject from the event type', () => {
    expect(subjectForType('app.tunako.chat.message.created')).toBe('tunako.chat.message.created');
    expect(subjectForType('app.tunako.drive.file.shared', 'x')).toBe('x.drive.file.shared');
    expect(valid().id).toMatch(/^[0-9a-f-]{36}$/);
    expect(randomUUID()).not.toBe(valid().id);
  });
});
