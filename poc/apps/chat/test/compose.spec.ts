import { describe, expect, it } from 'vitest';
import { parseTaskCommand, splitText, swapPicks } from '../web/src/compose';

// Friday 11 December 2026, local time.
const FRIDAY = new Date(2026, 11, 11);
const task = (text: string) => parseTaskCommand(text, FRIDAY);
const ctx = { org: 'acme', apps: { drive: 'http://localhost:4103', chat: 'http://localhost:4101' } };
const FILE = 'urn:tunako:acme:drive:file:5f0c';

describe('parseTaskCommand', () => {
  it('reads title, assignee and a weekday as the NEXT such day', () => {
    expect(task('/task Sell the pasta <@bob> thursday')).toEqual({
      title: 'Sell the pasta',
      assigneeId: 'bob',
      dueOn: '2026-12-17',
    });
  });

  it.each([
    ['today', '2026-12-11'],
    ['tomorrow', '2026-12-12'],
    ['friday', '2026-12-18'], // never today: the next Friday
    ['saturday', '2026-12-12'],
    ['Monday', '2026-12-14'],
    ['aujourd’hui', '2026-12-11'],
    ["aujourd'hui", '2026-12-11'],
    ['demain', '2026-12-12'],
    ['lundi', '2026-12-14'],
    ['dimanche', '2026-12-13'],
    ['2027-01-05', '2027-01-05'],
  ])('date word %s is %s', (word, dueOn) => {
    expect(task(`/task Call the bank ${word}`)).toEqual({ title: 'Call the bank', dueOn });
  });

  it('crosses a year end', () => {
    expect(parseTaskCommand('/task Pay demain', new Date(2026, 11, 31))?.dueOn).toBe('2027-01-01');
  });

  it('keeps an unknown or impossible date in the title', () => {
    expect(task('/task Plan 2026-02-30')).toEqual({ title: 'Plan 2026-02-30' });
    expect(task('/task Plan next friday')?.dueOn).toBe('2026-12-18'); // only the last word is read
    expect(task('/task Plan the day after')).toEqual({ title: 'Plan the day after' });
    expect(task('/task Move constructor')).toEqual({ title: 'Move constructor' });
  });

  it('only reads a date word at the end', () => {
    expect(task('/task Thursday dinner')).toEqual({ title: 'Thursday dinner' });
  });

  it('finds the mention anywhere and drops it from the title', () => {
    expect(task('/task <@bob> Sell the pasta')).toEqual({ title: 'Sell the pasta', assigneeId: 'bob' });
  });

  it('is null for anything that is not /task', () => {
    expect(task('hello /task')).toBeNull();
    expect(task('/tasks list')).toBeNull();
    expect(task('/taskforce')).toBeNull();
  });

  it('gives an empty title for a bare command', () => {
    expect(task('/task')?.title).toBe('');
    expect(task('/task tomorrow')?.title).toBe('');
  });
});

describe('swapPicks', () => {
  it('swaps each pick for its URN or mention token', () => {
    const picks = [
      { shown: '#Budget.md', real: FILE },
      { shown: '@Bob Durand', real: '<@bob>' },
    ];
    expect(swapPicks('look at #Budget.md @Bob Durand', picks)).toBe(`look at ${FILE} <@bob>`);
  });

  it('swaps the longer pick first and every occurrence', () => {
    const picks = [
      { shown: '#Report', real: 'urn:tunako:acme:tasks:task:a' },
      { shown: '#Report 2', real: 'urn:tunako:acme:tasks:task:b' },
    ];
    expect(swapPicks('#Report 2 and #Report and #Report', picks)).toBe(
      'urn:tunako:acme:tasks:task:b and urn:tunako:acme:tasks:task:a and urn:tunako:acme:tasks:task:a',
    );
  });

  it('leaves a pick the user deleted alone, and treats "$&" in a replacement literally', () => {
    expect(swapPicks('nothing', [{ shown: '#gone', real: 'x' }])).toBe('nothing');
    expect(swapPicks('#a', [{ shown: '#a', real: '$&' }])).toBe('$&');
  });
});

describe('splitText', () => {
  it('turns URNs, app URLs and mentions into segments, and keeps the sentence around them', () => {
    const parts = splitText(`See ${FILE}, or http://localhost:4103/r/${FILE}. cc <@bob>!`, ctx);
    expect(parts.map((p) => ('text' in p ? p.text : 'urn' in p ? `[${p.urn}]` : `@${p.userId}`))).toEqual([
      'See ',
      `[${FILE}]`,
      ', or ',
      `[${FILE}]`,
      '. cc ',
      '@bob',
      '!',
    ]);
  });

  it('leaves a URL of another site as text', () => {
    expect(splitText('see https://example.com/x', ctx)).toEqual([
      { at: 0, text: 'see https://example.com/x' },
    ]);
  });

  it('gives only links for a message that is a bare link', () => {
    const parts = splitText(FILE, ctx);
    expect(parts).toEqual([{ at: 0, urn: FILE }]);
  });
});
