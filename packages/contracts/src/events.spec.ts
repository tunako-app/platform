import { describe, expect, it } from 'vitest';
import { assertValidEvent, deletedTypeOf, isDeletedEvent, validateEvent } from './index.js';

const TASK = 'urn:tunako:acme:tasks:task:t1';
const MSG = 'urn:tunako:acme:chat:message:m1';
const FILE = 'urn:tunako:acme:drive:file:f1';
const CH = 'urn:tunako:acme:chat:channel:general';

const envelope = (type: string, subject: string, data: Record<string, unknown>) => ({
  specversion: '1.0',
  id: '0b7c2f1e-5d4a-4c1e-9a55-1f6f0c8f3a10',
  source: 'urn:tunako:acme:tasks',
  type,
  subject,
  time: '2026-01-01T10:00:00.000Z',
  datacontenttype: 'application/json',
  tunakoorg: 'acme',
  tunakoactor: 'alice',
  data,
});

const completed = () =>
  envelope('app.tunako.tasks.task.completed', TASK, {
    taskUrn: TASK,
    title: 'Write the brief',
    completedBy: 'alice',
    sourceUrn: MSG,
    refs: [{ urn: MSG, rel: 'source' }],
  });

describe('event validation', () => {
  it('accepts one event of each type', () => {
    const events = [
      envelope('app.tunako.chat.message.created', MSG, {
        messageUrn: MSG,
        channelUrn: CH,
        authorId: 'alice',
        text: 'hi',
        refs: [],
      }),
      envelope('app.tunako.tasks.task.created', TASK, {
        taskUrn: TASK,
        title: 't',
        createdBy: 'alice',
        sourceUrn: MSG,
        refs: [{ urn: MSG, rel: 'source' }],
      }),
      completed(),
      envelope('app.tunako.drive.file.created', FILE, {
        fileUrn: FILE,
        name: 'a.txt',
        ownerId: 'alice',
        mimeType: 'text/plain',
        size: 3,
        textContent: 'abc',
        refs: [],
      }),
      envelope('app.tunako.drive.file.shared', FILE, { fileUrn: FILE, userId: 'bob', refs: [] }),
    ];
    for (const e of events) expect(validateEvent(e)).toMatchObject({ ok: true });
  });

  it('rejects a bad envelope field', () => {
    expect(validateEvent({ ...completed(), specversion: '0.3' }).ok).toBe(false);
    expect(validateEvent({ ...completed(), id: 'not-a-uuid' }).ok).toBe(false);
    expect(validateEvent({ ...completed(), type: 'tasks.completed' }).ok).toBe(false);
    const { tunakoactor, ...noActor } = completed();
    expect(validateEvent(noActor).ok).toBe(false);
  });

  it('rejects a well-formed type that has no schema and is not a deletion', () => {
    const r = validateEvent({ ...completed(), type: 'app.tunako.chat.message.edited' });
    expect(r).toEqual({ ok: false, errors: ['unknown event type app.tunako.chat.message.edited'] });
  });

  it('rejects data that does not match the schema of its type', () => {
    const e = completed();
    const missing = validateEvent({ ...e, data: { taskUrn: TASK, title: 'x', refs: [] } });
    expect(missing).toMatchObject({ ok: false });
    if (!missing.ok) expect(missing.errors.join(' ')).toMatch(/completedBy/);
    expect(validateEvent({ ...e, data: { ...e.data, refs: [{ urn: MSG, rel: 'friend' }] } }).ok).toBe(false);
    expect(validateEvent({ ...e, data: { ...e.data, extra: 1 } }).ok).toBe(false);
  });

  it('rejects non-objects without throwing', () => {
    for (const junk of [null, undefined, 'x', 42, []]) expect(validateEvent(junk).ok).toBe(false);
  });

  it('assertValidEvent throws on a bad event', () => {
    expect(() => assertValidEvent({})).toThrow(/invalid event/);
  });
});

describe('the .deleted convention', () => {
  it('is open to any app and type', () => {
    for (const subject of [MSG, FILE, 'urn:tunako:acme:crm:account:a1']) {
      const e = envelope(deletedTypeOf(subject), subject, {});
      const r = validateEvent(e);
      expect(r).toMatchObject({ ok: true });
      if (r.ok) expect(isDeletedEvent(r.event)).toBe(true);
    }
  });

  it('builds the type from the URN', () => {
    expect(deletedTypeOf(FILE)).toBe('app.tunako.drive.file.deleted');
    expect(() => deletedTypeOf('nope')).toThrow(/not a URN/);
  });

  it('must name the app and type of its subject', () => {
    expect(validateEvent(envelope('app.tunako.drive.file.deleted', MSG, {})).ok).toBe(false);
    expect(validateEvent(envelope('app.tunako.chat.message.deleted', MSG, {})).ok).toBe(true);
  });

  it('carries no data', () => {
    expect(validateEvent(envelope('app.tunako.drive.file.deleted', FILE, { name: 'x' })).ok).toBe(false);
  });

  it('is not mistaken for another event', () => {
    expect(isDeletedEvent(completed() as never)).toBe(false);
  });
});
