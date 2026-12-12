import { APP_IDS, type AppId } from './apps.js';

/**
 * URN helpers shared by servers (re-exported by @tunako/nest) and browsers
 * (`@tunako/contracts/urn`). Pure, no dependencies.
 *
 * Shape: `urn:tunako:<org>:<app>:<type>:<id>`, e.g. `urn:tunako:acme:drive:file:5f0c...`.
 * The web URL of an object is `<app public url>/r/<urn>` (every SPA routes `/r/:urn`).
 */

/** Whoever can own an object or serve a URL: the sixteen apps and the hub. */
export type AppName = AppId | 'hub';
export const APP_NAMES: readonly AppName[] = [...APP_IDS, 'hub'];

export interface ParsedUrn {
  org: string;
  app: string;
  type: string;
  id: string;
}

const URN_RE = /^urn:tunako:([a-z0-9-]+):([a-z]+):([a-z]+):([A-Za-z0-9_-]+)$/;
/** Same pattern, unanchored, to find URNs inside free text. */
const URN_IN_TEXT_RE = /urn:tunako:[a-z0-9-]+:[a-z]+:[a-z]+:[A-Za-z0-9_-]+/g;

export function parseUrn(urn: string): ParsedUrn | null {
  const m = URN_RE.exec(urn);
  return m ? { org: m[1], app: m[2], type: m[3], id: m[4] } : null;
}

export function isUrn(value: string): boolean {
  return URN_RE.test(value);
}

export function formatUrn(parts: ParsedUrn): string {
  return `urn:tunako:${parts.org}:${parts.app}:${parts.type}:${parts.id}`;
}

/**
 * The URN types the platform knows today, by app. An app may add its own; these are the shared ones.
 *
 * Only types that have an OpenFGA type of the same name are listed: the OpenFGA object of a URN is
 * `<type>:<id>` whatever the app, so two apps cannot share a type name, and a type with no tuples cannot be
 * checked. That is why Mail's conversation is `mailthread` (not `thread`, which is Chat's discussion about
 * an object and has no tuples of its own), and why an end to end encrypted chat message has no URN at all:
 * the conversation (`chat:conversation`) is the object, a ciphertext is not.
 */
export const URN_TYPES = {
  chat: ['channel', 'message', 'conversation', 'call'],
  mail: ['mailbox', 'mailthread', 'calendar', 'event', 'addressbook'],
  notes: ['space', 'page'],
  tasks: ['task', 'project'],
  drive: ['file', 'folder', 'backup'],
  id: ['user', 'team'],
  people: ['employee', 'team', 'leave'],
  home: ['request'],
  vault: ['secret'],
  // Phase 3. Sign's type is `signrequest`, not `request`: `home:request` is already a type name and the OpenFGA
  // object of a URN is `<type>:<id>` whatever the app. Docs has no type: a document is a `drive:file`.
  crm: ['account', 'contact', 'opportunity', 'lead'],
  sign: ['signrequest'],
  expenses: ['report', 'expense'],
} as const;

/**
 * The OpenFGA object (`file:<id>`) and the relation that means "may view" for a URN's type, or null for
 * a URN that is not a viewable object: a malformed one, and `id:user`. A user is a subject in the model,
 * not an object with a `viewer` relation; the directory (`GET /api/users` on ID) is open to every member.
 */
export function fgaObjectOf(urn: string): { object: string; relation: string } | null {
  const p = parseUrn(urn);
  if (!p || (p.app === 'id' && p.type === 'user')) return null;
  // Channels and teams have no `viewer` relation in the model: being a member is what lets you see one.
  const isMembership = p.type === 'channel' || p.type === 'team';
  return { object: `${p.type}:${p.id}`, relation: isMembership ? 'member' : 'viewer' };
}

export interface UrnUrlContext {
  /** Organization used when a pretty URL (`/files/<id>`) has to be turned into a URN. */
  org: string;
  /** Public base URL of each app, e.g. { drive: 'http://localhost:5103' }. */
  apps: Partial<Record<AppName, string>>;
}

/** Pretty (non-/r/) URL paths each app serves, as [regex on the path, type]. First group is the id. */
const PRETTY_PATHS: Record<string, Array<[RegExp, string]>> = {
  chat: [
    [/^\/channels\/([A-Za-z0-9_-]+)\/?$/, 'channel'],
    [/^\/messages\/([A-Za-z0-9_-]+)\/?$/, 'message'],
    [/^\/conversations\/([A-Za-z0-9_-]+)\/?$/, 'conversation'],
  ],
  mail: [
    [/^\/threads\/([A-Za-z0-9_-]+)\/?$/, 'mailthread'],
    [/^\/events\/([A-Za-z0-9_-]+)\/?$/, 'event'],
  ],
  notes: [
    [/^\/pages\/([A-Za-z0-9_-]+)\/?$/, 'page'],
    [/^\/spaces\/([A-Za-z0-9_-]+)\/?$/, 'space'],
  ],
  tasks: [
    [/^\/tasks\/([A-Za-z0-9_-]+)\/?$/, 'task'],
    [/^\/projects\/([A-Za-z0-9_-]+)\/?$/, 'project'],
  ],
  drive: [[/^\/files\/([A-Za-z0-9_-]+)\/?$/, 'file']],
  crm: [
    [/^\/accounts\/([A-Za-z0-9_-]+)\/?$/, 'account'],
    [/^\/contacts\/([A-Za-z0-9_-]+)\/?$/, 'contact'],
    [/^\/opportunities\/([A-Za-z0-9_-]+)\/?$/, 'opportunity'],
    [/^\/leads\/([A-Za-z0-9_-]+)\/?$/, 'lead'],
  ],
  sign: [[/^\/requests\/([A-Za-z0-9_-]+)\/?$/, 'signrequest']],
  expenses: [
    [/^\/reports\/([A-Za-z0-9_-]+)\/?$/, 'report'],
    [/^\/expenses\/([A-Za-z0-9_-]+)\/?$/, 'expense'],
  ],
};

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Turns a URN, a `<app url>/r/<urn>` URL or an app's own pretty URL (`<drive url>/files/<id>`) into a
 * URN. Returns null for anything else (including URLs of unknown origins).
 */
export function urlToUrn(input: string, ctx: UrnUrlContext): string | null {
  const text = input.trim();
  if (isUrn(text)) return text;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const app = (Object.keys(ctx.apps) as AppName[]).find((a) => {
    const base = ctx.apps[a];
    return base !== undefined && originOf(base) === url.origin;
  });
  if (!app) return null;
  const path = decodeURIComponent(url.pathname);
  if (path.startsWith('/r/')) {
    const candidate = path.slice(3);
    return isUrn(candidate) ? candidate : null;
  }
  for (const [re, type] of PRETTY_PATHS[app] ?? []) {
    const m = re.exec(path);
    if (m) return formatUrn({ org: ctx.org, app, type, id: m[1] });
  }
  return null;
}

/** Every URN and known app URL found in free text, as URNs, deduplicated, in order of appearance. */
export function extractUrns(text: string, ctx: UrnUrlContext): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(URN_IN_TEXT_RE)) found.add(m[0]);
  for (const m of text.matchAll(/https?:\/\/[^\s<>"')]+/g)) {
    const urn = urlToUrn(m[0].replace(/[.,;:!?]+$/, ''), ctx);
    if (urn) found.add(urn);
  }
  return [...found];
}

/** `<app public url>/r/<urn>`, the URL a card links to. */
export function urnToUrl(urn: string, appUrl: string): string {
  return `${appUrl.replace(/\/$/, '')}/r/${urn}`;
}

/**
 * A mention is stored in a message's text as `<@userId>` (the composer swaps the `@Name` it shows for
 * it). Chat reads the ids back with `extractMentions`; the web splits text on `MENTION_RE`.
 */
export const MENTION_RE = /<@([A-Za-z0-9_.-]+)>/g;

export const mentionToken = (userId: string): string => `<@${userId}>`;

/** The user ids mentioned in a text, deduplicated, in order of appearance. */
export function extractMentions(text: string): string[] {
  return [...new Set([...text.matchAll(MENTION_RE)].map((m) => m[1]))];
}
