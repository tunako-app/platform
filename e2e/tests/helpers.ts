import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jetstream } from '@nats-io/jetstream';
import { connect } from '@nats-io/transport-node';
import { type Browser, type BrowserContext, expect, type Page } from '@playwright/test';
import pg from 'pg';

const e2eDir = join(dirname(fileURLToPath(import.meta.url)), '..');
export const run = JSON.parse(readFileSync(join(e2eDir, '.run', 'state.json'), 'utf8')) as {
  run: string;
  org: string;
  urls: Record<'id' | 'people' | 'drive' | 'home' | 'hub' | 'chat' | 'tasks' | 'mail' | 'notes', string>;
  mailDomain: string;
  admin: { id: string; name: string; enrolUrl: string };
  cli: { cwd: string; env: Record<string, string> };
};
export const urls = run.urls;
export type App = keyof typeof urls;

/** A person with a browser of their own and a virtual authenticator (their "device") holding their passkeys. */
export interface Person {
  context: BrowserContext;
  page: Page;
  /** Saves cookies, local storage and passkeys so that a later test (maybe in another worker) can resume. */
  close(): Promise<void>;
}

const peopleDir = join(e2eDir, '.run', 'people');

/**
 * Opens a person's browser, restoring what an earlier test saved for the same key. Nothing lives in memory
 * between tests: Playwright restarts its worker after a failed test, and one failure must not hide the rest.
 */
export async function openPerson(
  browser: Browser,
  key: string,
  options: { userAgent?: string } = {},
): Promise<Person> {
  mkdirSync(peopleDir, { recursive: true });
  const file = join(peopleDir, `${key}.json`);
  const saved = existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : { storage: undefined, passkeys: [] };
  const context = await browser.newContext({
    storageState: saved.storage,
    locale: 'fr-FR',
    permissions: ['camera', 'microphone'],
    userAgent: options.userAgent,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  for (const credential of saved.passkeys) {
    await cdp.send('WebAuthn.addCredential', { authenticatorId, credential });
  }
  return {
    context,
    page,
    async close() {
      const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
      const storage = await context.storageState({ indexedDB: true });
      writeFileSync(file, JSON.stringify({ storage, passkeys: credentials }));
      await context.close();
    },
  };
}

/** The one-hour link ID gives for an account: `node dist/cli.js enrol <user>`, as an administrator would. */
export function enrolLink(userId: string): string {
  const out = execFileSync(process.execPath, ['dist/cli.js', 'enrol', userId, 'invite'], {
    cwd: run.cli.cwd,
    env: { ...process.env, ...run.cli.env },
    encoding: 'utf8',
  });
  const link = out.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error(`enrol printed no link: ${out}`);
  return link;
}

/** The first-passkey assistant: creates the passkey on this device and goes on to the person's account. */
export async function registerPasskey(page: Page, link: string) {
  await page.goto(link);
  await page.getByRole('button', { name: 'Créer ma passkey' }).click();
  await page.getByRole('button', { name: /Continuer vers les codes/ }).click();
  await page.getByRole('button', { name: /ouvrir mes applis/ }).click();
  await expect(page).toHaveURL(/\/account\//);
}

/** Opens an app's page, as a person typing its address: no reload, no second chance. */
export async function open(page: Page, app: App, path = '/') {
  await page.goto(urls[app] + path);
}

/** The access token an app's SPA holds for the person (what the browser sends to the API). */
export async function tokenOf(page: Page, app: App): Promise<string> {
  // The SPA stores the token when its sign-in callback ends, a moment after the page opened: wait for it.
  for (let attempt = 0; ; attempt++) {
    const { origins } = await page.context().storageState();
    const entry = origins
      .find((o) => o.origin === urls[app])
      ?.localStorage.find((i) => i.name.startsWith('oidc.user'));
    if (entry) return JSON.parse(entry.value).access_token;
    if (attempt >= 40) throw new Error(`no token held for ${app}`);
    await page.waitForTimeout(250);
  }
}

/** A call to an app's API with a person's token. */
export async function api(token: string, app: App, path: string) {
  const res = await fetch(urls[app] + path, { headers: { authorization: `Bearer ${token}` } });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

/** The token's payload. */
export function claims(token: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
}

/** Dates in the future, on a working day, so that a leave request counts days. */
export function workingDay(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** What the admin does in People to welcome someone: a validated arrival starting today. Returns the board URL. */
export async function createEmployee(
  page: Page,
  p: { name: string; email: string; job: string; team: string; manager?: string },
) {
  await open(page, 'people', '/movements/new');
  await page.getByLabel('Nom complet').fill(p.name);
  await page.getByLabel('Adresse mail professionnelle').fill(p.email);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByLabel('Poste', { exact: true }).fill(p.job);
  if (p.manager) await page.getByLabel('Manager').selectOption({ label: p.manager });
  await page.getByLabel('Date d’arrivée').fill(new Date().toISOString().slice(0, 10));
  await page.getByLabel(p.team, { exact: true }).check();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Valider l’arrivée' }).click();
  await expect(page).toHaveURL(/\/movements\/[^/]+\/arrival/);
  return page.url();
}

/** The arrival board's row of an app ("ID", "Drive"). */
export const boardRow = (page: Page, app: string) => page.getByRole('row', { name: new RegExp(`^${app} `) });

/** The apps that report an arrival to People's board: the six of TUNAKO_APPS that have something to do. */
export const arrivalApps = ['ID', 'Mail', 'Chat', 'Drive', 'Notes', 'Tasks'];

/** Waits for every enabled app to report on the arrival board. */
export async function waitForArrival(page: Page) {
  for (const app of arrivalApps) await expect(boardRow(page, app)).toContainText('Fait', { timeout: 60_000 });
}

/** The ID account id of a person, read from the administrator's user list ("Ouvrir" leads to /admin/users/<id>). */
export async function idUserOf(adminPage: Page, name: string): Promise<string> {
  await adminPage.goto(`${urls.id}/admin/users`);
  await adminPage
    .getByRole('row', { name: new RegExp(name) })
    .getByRole('link', { name: 'Ouvrir' })
    .click();
  await expect(adminPage).toHaveURL(/\/admin\/users\/[^/]+$/);
  return adminPage.url().split('/').pop() as string;
}

/** What each person of the journey is called. Fixed: the organisation is new at every run. */
export const people = {
  admin: { key: 'admin', name: run.admin.name, first: 'Alice' },
  employee: {
    key: 'employee',
    id: 'camille-durand',
    name: 'Camille Durand',
    first: 'Camille',
    email: `camille@${run.org}.test`,
  },
  outsider: {
    key: 'outsider',
    id: 'thomas-tiers',
    name: 'Thomas Tiers',
    first: 'Thomas',
    email: `thomas@${run.org}.test`,
  },
};
export const team = 'Finance';
export const fileName = `rapport${run.run}.txt`;
export const searchTerm = `rapport${run.run}`;

/** Runs `fn` with a person's browser, and saves their state whatever happens. */
export async function as<T>(
  browser: Browser,
  key: string,
  fn: (person: Person) => Promise<T>,
  options: { userAgent?: string } = {},
): Promise<T> {
  const person = await openPerson(browser, key, options);
  try {
    return await fn(person);
  } finally {
    await person.close();
  }
}

/**
 * The events of one type published in this run, read from the run's own JetStream stream (the bus is what the
 * screens cannot show). `type` is the CloudEvent type without its `app.tunako.` prefix, e.g. `mail.mailbox.provisioned`.
 */
export interface BusEvent {
  id: string;
  time: string;
  // biome-ignore lint/suspicious/noExplicitAny: the data of any event type; each test reads the fields it knows
  data: any;
}
export async function events(type: string): Promise<BusEvent[]> {
  const nc = await connect({ servers: process.env.NATS_URL ?? 'nats://127.0.0.1:5122' });
  try {
    const consumer = await jetstream(nc).consumers.get(`E2E${run.run.toUpperCase()}`, {
      filter_subjects: [`e2e${run.run}.${type}`],
      deliver_policy: 'all',
    });
    const out: BusEvent[] = [];
    for await (const m of await consumer.fetch({ max_messages: 500, expires: 1500 }))
      out.push(m.json<BusEvent>());
    return out;
  } finally {
    await nc.close();
  }
}

/** A query on one app's own database of this run (the data the app keeps, which no screen shows). */
export async function sql<T = Record<string, unknown>>(
  app: App,
  text: string,
  values: unknown[] = [],
): Promise<T[]> {
  const base = (process.env.E2E_PG_URL ?? 'postgres://postgres@127.0.0.1:5132/postgres').replace(
    /\/[^/]*$/,
    '',
  );
  const client = new pg.Client({ connectionString: `${base}/e2e_${run.run}_${app}` });
  await client.connect();
  try {
    return (await client.query(text, values)).rows as T[];
  } finally {
    await client.end();
  }
}
