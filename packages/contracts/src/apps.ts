/**
 * The app manifest: the sixteen Tunako apps, which ones need which, and the two functions that turn a
 * wish ("I want mail and expenses") into the set that really runs.
 *
 * No dependency, so a browser can import it (`@tunako/contracts/apps`) without pulling in Ajv.
 *
 * `requires` is a hard dependency: the app cannot do its job without the other one, so disabling the
 * other disables it too, and enabling it enables the other. `uses` is a soft one: the app shows extra
 * features when the other is there, and only those features vanish when it is not. `uses` never cascades.
 * Rule for `requires`: keep it minimal. If the catalogue of interactions says "the feature is hidden"
 * when the other app is absent, it is a `use`, not a `require`.
 * Rule for `uses`: the app has at least three catalogued interactions with it, or its scope names it.
 *
 * `id` and `home` (and the hub, which is not an app) are always on: see {@link ALWAYS_ON}.
 */

export type AppId =
  | 'chat'
  | 'mail'
  | 'crm'
  | 'ai'
  | 'docs'
  | 'notes'
  | 'drive'
  | 'tasks'
  | 'forms'
  | 'home'
  | 'expenses'
  | 'people'
  | 'vault'
  | 'id'
  | 'sign'
  | 'devices';

export type Family = 'talk' | 'create' | 'organise' | 'run';

export interface AppEntry {
  /** Display name, as written in the interface ("Chat", "Expenses"). */
  name: string;
  /** Brand family: sets the card accent colour. */
  family: Family;
  /** Hard dependencies. */
  requires: readonly AppId[];
  /** Soft dependencies. */
  uses: readonly AppId[];
}

// The order of the keys is the order of the Tunako bar.
export const APPS: Record<AppId, AppEntry> = {
  // Talk
  chat: {
    name: 'Chat',
    family: 'talk',
    requires: [],
    uses: ['drive', 'tasks', 'ai', 'crm', 'mail', 'notes', 'people'],
  },
  // Attachments become shared Drive links: Mail is built around that, so it needs Drive.
  mail: {
    name: 'Mail',
    family: 'talk',
    requires: ['drive'],
    uses: ['crm', 'people', 'chat', 'expenses', 'ai', 'tasks'],
  },
  // Quotes and invoices live in Invoicerr (not an app of the suite), so the CRM no longer uses Docs: the quote
  // template Docs fills from an opportunity is Docs's use of the CRM. The account folder is Drive, a salesperson
  // arrives and leaves through People, a lead comes from a Forms form.
  crm: {
    name: 'CRM',
    family: 'talk',
    requires: [],
    uses: ['chat', 'mail', 'tasks', 'drive', 'sign', 'people', 'forms', 'ai'],
  },
  ai: { name: 'AI', family: 'talk', requires: [], uses: ['drive', 'docs'] },
  // Create
  // Documents are Drive files, "Docs blocks creation because storage is mandatory".
  docs: {
    name: 'Docs',
    family: 'create',
    requires: ['drive'],
    uses: ['chat', 'crm', 'sign', 'ai', 'people', 'mail', 'tasks', 'forms', 'notes'],
  },
  notes: {
    name: 'Notes',
    family: 'create',
    requires: [],
    uses: ['drive', 'chat', 'ai', 'tasks', 'people', 'mail'],
  },
  drive: {
    name: 'Drive',
    family: 'create',
    requires: [],
    uses: ['chat', 'mail', 'ai', 'tasks', 'sign', 'devices', 'people'],
  },
  // Organise
  tasks: {
    name: 'Tasks',
    family: 'organise',
    requires: [],
    uses: ['chat', 'mail', 'crm', 'ai', 'drive', 'notes', 'forms', 'people'],
  },
  forms: {
    name: 'Forms',
    family: 'organise',
    requires: [],
    uses: ['docs', 'chat', 'mail', 'crm', 'tasks', 'people'],
  },
  // The start page reads the hub, which already drops disabled apps: it uses nobody directly.
  home: { name: 'Home', family: 'organise', requires: [], uses: [] },
  // A receipt is a Drive file; the report only keeps its reference.
  expenses: {
    name: 'Expenses',
    family: 'organise',
    requires: ['drive'],
    uses: ['chat', 'mail', 'tasks', 'people', 'ai'],
  },
  // Run
  people: {
    name: 'People',
    family: 'run',
    requires: [],
    uses: ['chat', 'mail', 'crm', 'docs', 'drive', 'notes', 'tasks', 'expenses', 'vault', 'devices'],
  },
  // Access follows People's teams, but a vault works without them.
  vault: { name: 'Vault', family: 'run', requires: [], uses: ['people'] },
  id: { name: 'ID', family: 'run', requires: [], uses: [] },
  // The document to sign is a frozen Drive file, and the signed original is archived next to it. Docs converts
  // an Office file into the PDF that is frozen.
  sign: {
    name: 'Sign',
    family: 'run',
    requires: ['drive'],
    uses: ['crm', 'mail', 'tasks', 'docs', 'people', 'chat'],
  },
  // Devices enrol computers under ID accounts and store their recovery keys in Vault.
  devices: { name: 'Devices', family: 'run', requires: ['vault', 'id'], uses: ['chat', 'people', 'tasks'] },
};

/** Every app id, in the order of the Tunako bar. */
export const APP_IDS = Object.keys(APPS) as AppId[];

/** Apps that cannot be disabled: everything else needs an account (id), and home is the entry point and the common bar. */
export const ALWAYS_ON: readonly AppId[] = ['id', 'home'];

export function isAppId(value: string): value is AppId {
  return Object.hasOwn(APPS, value);
}

const inManifestOrder = (ids: Iterable<AppId>): AppId[] => {
  const set = new Set(ids);
  return APP_IDS.filter((id) => set.has(id));
};

export interface ResolvedApps {
  /** What runs, in manifest order: what was asked, what it requires, and the always-on apps. */
  enabled: AppId[];
  /** Enabled although nobody asked, because something asked requires them. */
  added: AppId[];
  /** Asked names that are not apps (a typo). The caller decides whether that is fatal. */
  refused: string[];
}

/** Turns the apps somebody wants into the set that runs: adds what they require, reports typos. */
export function resolveApps(wanted: readonly string[]): ResolvedApps {
  const asked = wanted.filter(isAppId);
  const enabled = new Set<AppId>(ALWAYS_ON);
  const visit = (id: AppId) => {
    if (enabled.has(id)) return;
    enabled.add(id);
    for (const needed of APPS[id].requires) visit(needed);
  };
  for (const id of asked) visit(id);
  const wasAsked = new Set([...asked, ...ALWAYS_ON]);
  return {
    enabled: inManifestOrder(enabled),
    added: inManifestOrder([...enabled].filter((id) => !wasAsked.has(id))),
    refused: wanted.filter((w) => !isAppId(w)),
  };
}

export interface DisabledApps {
  enabled: AppId[];
  /** Disabled with it, because they require it (directly or through another). */
  alsoDisabled: AppId[];
}

/** Disables an app and, in cascade, every enabled app that requires it. */
export function disableApp(enabled: readonly AppId[], app: AppId): DisabledApps {
  if (ALWAYS_ON.includes(app)) throw new Error(`${app} is always on and cannot be disabled`);
  const gone = new Set<AppId>([app]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const id of enabled) {
      if (!gone.has(id) && APPS[id].requires.some((r) => gone.has(r))) {
        gone.add(id);
        grew = true;
      }
    }
  }
  return {
    enabled: inManifestOrder(enabled.filter((id) => !gone.has(id))),
    alsoDisabled: inManifestOrder([...gone].filter((id) => id !== app && enabled.includes(id))),
  };
}

/**
 * Reads the `TUNAKO_APPS` environment variable (comma list). Unset or blank means every app: a
 * default install runs the whole suite.
 */
export function appsFromEnv(value: string | undefined): ResolvedApps {
  const names = (value ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return resolveApps(names.length === 0 ? APP_IDS : names);
}
