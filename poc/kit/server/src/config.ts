import { join } from 'node:path';
import type { AppName } from '@tunako-poc/contracts';

/** DI token of the resolved {@link TunakoConfig}. */
export const TUNAKO_CONFIG = 'TUNAKO_CONFIG';

/** Every setting a service reads, resolved once from env with localhost defaults (no `.env` needed). */
export interface TunakoConfig {
  app: AppName;
  /** Organization slug, `acme` in the POC (env TUNAKO_ORG). */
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
  /** The single audience of every access token (POC simplification). */
  oidcResource: string;
  /** Browser-facing base URL of each app. */
  appUrls: Record<AppName, string>;
  migrationsDir: string;
  /** Built SPA to serve; undefined or missing on disk means API only. */
  webDir?: string;
  /** Start the outbox relay at boot (default true). */
  relay: boolean;
}

export const DEFAULT_PORTS: Record<AppName, number> = {
  id: 4100,
  chat: 4101,
  tasks: 4102,
  drive: 4103,
  hub: 4104,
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
  const issuer = env.OIDC_ISSUER ?? appUrls.id;
  const cfg: TunakoConfig = {
    app: opts.app,
    org: env.TUNAKO_ORG ?? 'acme',
    host: env.HOST ?? '127.0.0.1',
    port: Number(env.PORT ?? DEFAULT_PORTS[opts.app]),
    databaseUrl: env.DATABASE_URL ?? `postgres://postgres@127.0.0.1:4132/${opts.app}`,
    natsUrl: env.NATS_URL ?? 'nats://127.0.0.1:4122',
    natsStream: env.NATS_STREAM ?? 'TUNAKO',
    natsSubjectPrefix: env.NATS_SUBJECT_PREFIX ?? 'tunako',
    openfgaUrl: env.OPENFGA_URL ?? 'http://127.0.0.1:4180',
    openfgaStoreName: env.OPENFGA_STORE_NAME ?? 'tunako-poc',
    fgaWaitMs: Number(env.FGA_WAIT_MS ?? 120_000),
    oidcIssuer: issuer,
    oidcJwksUrl: env.OIDC_JWKS_URL ?? `${issuer}/jwks`,
    oidcResource: env.OIDC_RESOURCE ?? 'urn:tunako:poc:api',
    appUrls,
    migrationsDir: opts.migrationsDir,
    // By convention apps/<app>/migrations sits next to apps/<app>/web.
    webDir: env.WEB_DIR ?? opts.webDir ?? join(opts.migrationsDir, '..', 'web', 'dist'),
    relay: env.OUTBOX_RELAY !== 'off',
    ...opts.overrides,
  };
  return cfg;
}
