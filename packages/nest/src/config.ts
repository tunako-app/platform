import { join } from 'node:path';
import { type AppId, type AppName, appsFromEnv } from '@tunako/contracts';

/** DI token of the resolved {@link TunakoConfig}. */
export const TUNAKO_CONFIG = 'TUNAKO_CONFIG';

/** Every setting a service reads, resolved once from env with localhost defaults (no `.env` needed). */
export interface TunakoConfig {
  app: AppName;
  /** Organization slug (env TUNAKO_ORG). */
  org: string;
  host: string;
  port: number;
  databaseUrl: string;
  natsUrl: string;
  /** JetStream stream and subject prefix. Tests override them to stay out of the real stream. */
  natsStream: string;
  natsSubjectPrefix: string;
  openfgaUrl: string;
  openfgaStoreName: string;
  /** How long boot waits for the OpenFGA store to exist (the seed creates it). */
  fgaWaitMs: number;
  /** Public issuer, checked against the token's `iss`. */
  oidcIssuer: string;
  /** Where the JWKS is fetched from (internal URL in compose). */
  oidcJwksUrl: string;
  /** The single audience of every access token. */
  oidcResource: string;
  /** The longest an access token can live (env TOKEN_MAX_AGE_SECONDS): older revocations are purged. */
  tokenMaxAgeSeconds: number;
  /** How often the revocation memory merges the table, for events another replica handled. */
  revocationRefreshMs: number;
  /** Browser-facing base URL of each app and of the hub. */
  appUrls: Record<AppName, string>;
  /** The apps that run (env TUNAKO_APPS resolved: requirements added, `id` always there). */
  enabledApps: AppId[];
  /** The ones in `enabledApps` that nobody asked for but something asked requires: boot logs them. */
  addedApps: AppId[];
  migrationsDir: string;
  /** Built SPA to serve; undefined or missing on disk means API only. */
  webDir?: string;
  /** Start the outbox relay at boot (default true). */
  relay: boolean;
}

// Local development defaults, 51xx like the stack. The hub is 5104 (the stack's port).
export const DEFAULT_PORTS: Record<AppName, number> = {
  id: 5100,
  chat: 5101,
  tasks: 5102,
  drive: 5103,
  hub: 5104,
  mail: 5105,
  crm: 5106,
  ai: 5107,
  docs: 5108,
  notes: 5109,
  forms: 5110,
  home: 5111,
  expenses: 5112,
  people: 5113,
  vault: 5114,
  sign: 5115,
  devices: 5116,
};

export interface ConfigOptions {
  app: AppName;
  migrationsDir: string;
  webDir?: string;
  overrides?: Partial<TunakoConfig>;
}

export function loadConfig(opts: ConfigOptions, env: NodeJS.ProcessEnv = process.env): TunakoConfig {
  const appUrls = Object.fromEntries(
    (Object.keys(DEFAULT_PORTS) as AppName[]).map((a) => [
      a,
      env[`APP_URL_${a.toUpperCase()}`] ?? `http://localhost:${DEFAULT_PORTS[a]}`,
    ]),
  ) as Record<AppName, string>;
  const apps = appsFromEnv(env.TUNAKO_APPS);
  // A typo in the list would silently disable an app: fail at boot instead.
  if (apps.refused.length > 0) {
    throw new Error(`TUNAKO_APPS names unknown apps: ${apps.refused.join(', ')}`);
  }
  const issuer = env.OIDC_ISSUER ?? appUrls.id;
  const cfg: TunakoConfig = {
    app: opts.app,
    org: env.TUNAKO_ORG ?? 'acme',
    host: env.HOST ?? '127.0.0.1',
    port: Number(env.PORT ?? DEFAULT_PORTS[opts.app]),
    databaseUrl: env.DATABASE_URL ?? `postgres://postgres@127.0.0.1:5132/${opts.app}`,
    natsUrl: env.NATS_URL ?? 'nats://127.0.0.1:5122',
    natsStream: env.NATS_STREAM ?? 'TUNAKO',
    natsSubjectPrefix: env.NATS_SUBJECT_PREFIX ?? 'tunako',
    openfgaUrl: env.OPENFGA_URL ?? 'http://127.0.0.1:5180',
    openfgaStoreName: env.OPENFGA_STORE_NAME ?? 'tunako',
    fgaWaitMs: Number(env.FGA_WAIT_MS ?? 120_000),
    oidcIssuer: issuer,
    oidcJwksUrl: env.OIDC_JWKS_URL ?? `${issuer}/jwks`,
    oidcResource: env.OIDC_RESOURCE ?? 'urn:tunako:api',
    tokenMaxAgeSeconds: Number(env.TOKEN_MAX_AGE_SECONDS ?? 86_400),
    revocationRefreshMs: Number(env.REVOCATION_REFRESH_MS ?? 5000),
    appUrls,
    enabledApps: apps.enabled,
    addedApps: apps.added,
    migrationsDir: opts.migrationsDir,
    // By convention apps/<app>/migrations sits next to apps/<app>/web.
    webDir: env.WEB_DIR ?? opts.webDir ?? join(opts.migrationsDir, '..', 'web', 'dist'),
    relay: env.OUTBOX_RELAY !== 'off',
    ...opts.overrides,
  };
  return cfg;
}
