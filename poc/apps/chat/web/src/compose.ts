import { extractMentions, MENTION_RE, type UrnUrlContext, urlToUrn } from '@tunako-poc/contracts/urn';

/** What the composer shows for a chosen object or person (`#Budget`, `@Bob Durand`) and what is sent. */
export interface Pick {
  shown: string;
  real: string;
}

/** Puts the real URN or mention token in place of everything the user picked and left in the text. */
export function swapPicks(text: string, picks: Pick[]): string {
  // Longest first, so `@Bob Durand` is swapped before a shorter pick that is a prefix of it.
  return [...picks]
    .sort((a, b) => b.shown.length - a.shown.length)
    .reduce((t, p) => t.replaceAll(p.shown, () => p.real), text);
}

// The date words are a fixed list (written down in the README): no "next friday", no "in 3 days".
const WEEKDAYS = new Map([
  ...['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].map(
    (d, i) => [d, i] as const,
  ),
  ...['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'].map((d, i) => [d, i] as const),
]);
const RELATIVE = new Map([
  ['today', 0],
  ["aujourd'hui", 0],
  ['tomorrow', 1],
  ['demain', 1],
]);

const pad = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM-DD` of a date word, or undefined. A weekday is its NEXT occurrence, never today. */
function dueDate(word: string, today: Date): string | undefined {
  const w = word.toLowerCase().replace('’', "'");
  if (/^\d{4}-\d{2}-\d{2}$/.test(w))
    return new Date(`${w}T00:00:00Z`).toISOString().startsWith(w) ? w : undefined;
  let ahead = RELATIVE.get(w);
  const weekday = WEEKDAYS.get(w);
  if (ahead === undefined && weekday !== undefined) ahead = ((weekday - today.getDay() + 6) % 7) + 1;
  if (ahead === undefined) return undefined;
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + ahead);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * `/task Sell the pasta <@bob> thursday`: the first mention is the assignee, a date word LAST in the
 * text is the due day, the rest is the title. Null when the text is not a /task command.
 */
export function parseTaskCommand(
  text: string,
  today = new Date(),
): { title: string; assigneeId?: string; dueOn?: string } | null {
  const m = /^\/task(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!m) return null;
  const rest = (m[1] ?? '').replace(MENTION_RE, ' ').replace(/\s+/g, ' ').trim();
  const words = rest.split(' ');
  const dueOn = dueDate(words.at(-1) ?? '', today);
  if (dueOn) words.pop();
  return { title: words.join(' '), assigneeId: extractMentions(m[1] ?? '')[0], dueOn };
}

/** A message's text cut into plain text, Tunako objects (a URN or an app URL) and mentions. */
export type Segment =
  | { at: number; text: string }
  | { at: number; urn: string }
  | { at: number; userId: string };

export function splitText(text: string, ctx: UrnUrlContext): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(/<@[A-Za-z0-9_.-]+>|urn:tunako:\S+|https?:\/\/\S+/g)) {
    const mention = /^<@(.+)>$/.exec(m[0])?.[1];
    const link = m[0].replace(/[.,;:!?)]+$/, ''); // what a sentence puts after a link is not part of it
    const urn = mention ? null : urlToUrn(link, ctx);
    if (!mention && !urn) continue; // some other URL: stays text
    out.push({ at: last, text: text.slice(last, m.index) });
    out.push(mention ? { at: m.index, userId: mention } : { at: m.index, urn: urn as string });
    last = m.index + (mention ? m[0].length : link.length);
  }
  out.push({ at: last, text: text.slice(last) });
  return out.filter((s) => !('text' in s) || s.text !== '');
}
