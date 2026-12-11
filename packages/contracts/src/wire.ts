import type { AppId } from './apps.js';
import type { AppName } from './urn.js';

/**
 * Shapes that cross HTTP between a server and the browser kit. Types only: both sides import them so
 * they cannot drift apart.
 */

/** What `GET /config.json` answers (public, served by every service). */
export interface PublicConfig {
  /** The app serving this config. */
  app: AppName;
  org: string;
  /** OIDC issuer, `clientId` is `<app>-web` and `resource` the audience of the access token. */
  issuer: string;
  clientId: string;
  resource: string;
  /** Browser-facing base URL of each app and of the hub. */
  apps: Record<AppName, string>;
  /** The apps that run in this organization (`TUNAKO_APPS` resolved), `id` included. */
  enabled: AppId[];
}

/**
 * One message of the hub's `GET /api/live` stream (Server-Sent Events): the type and the subject URN of an
 * event the user may view, or an {@link INBOX_CHANGED}. Never the payload: the browser re-fetches what it shows.
 */
export interface LiveEvent {
  type: string;
  subject: string;
}

/** `LiveEvent.type` of a change in the user's own inbox; `subject` is the URN of the object concerned. */
export const INBOX_CHANGED = 'inbox.changed';

/** One message of a discussion (`openapi/threads.yaml`). */
export interface ThreadMessage {
  /** URN of the `chat:message`. */
  urn: string;
  authorId: string;
  text: string;
  createdAt: string;
}

/** What `GET /api/threads?about=<urn>` answers, served by Chat. `threadUrn` is null until somebody comments. */
export interface Thread {
  about: string;
  threadUrn: string | null;
  messages: ThreadMessage[];
}
