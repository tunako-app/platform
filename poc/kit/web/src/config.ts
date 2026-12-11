import type { AppName } from '@tunako-poc/contracts/urn';

/** `GET /config.json` of the app serving the SPA (built by the server kit from env). */
export interface TunakoWebConfig {
  /** The app this SPA belongs to. */
  app: AppName;
  org: string;
  /** Public issuer of Tunako ID. */
  issuer: string;
  /** OIDC client id, `<app>-web`. */
  clientId: string;
  /** The audience every access token is requested for. */
  resource: string;
  /** Browser-facing base URL of each app. */
  apps: Record<AppName, string>;
}

export async function fetchConfig(): Promise<TunakoWebConfig> {
  const res = await fetch('/config.json');
  if (!res.ok) throw new Error(`/config.json returned ${res.status}`);
  return res.json();
}
