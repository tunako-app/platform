import { QueryClient } from '@tanstack/react-query';
import { APP_IDS, type AppId } from '@tunako/contracts/apps';
import type { AppName } from '@tunako/contracts/urn';
import type { PublicConfig } from '@tunako/contracts/wire';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { TunakoProvider, type TunakoSession } from '../src/session.js';

const urls = Object.fromEntries([...APP_IDS, 'hub'].map((a) => [a, `http://${a}.test`])) as Record<
  AppName,
  string
>;

export function sessionWith(enabled: AppId[], app: AppName = 'chat'): TunakoSession {
  const config: PublicConfig = {
    app,
    org: 'acme',
    issuer: 'http://id.test',
    clientId: `${app}-web`,
    resource: 'urn:tunako:api',
    apps: urls,
    enabled,
  };
  return {
    config,
    user: { id: 'alice', name: 'Alice Martin', org: 'acme', signOut: async () => {} },
    getToken: async () => 'token',
    expired: async () => {},
  };
}

/** A query client that never retries, so a failing request shows at once. */
export const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

export function wrapper(session: TunakoSession, client = newClient()) {
  return ({ children }: { children: ReactNode }) => (
    <TunakoProvider session={session} queryClient={client}>
      {children}
    </TunakoProvider>
  );
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Stubs `fetch`: the first route whose key is a substring of the URL answers; anything else is a 404. */
export function stubFetch(routes: Record<string, unknown | (() => Response)>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    const hit = Object.keys(routes).find((k) => url.includes(k));
    if (!hit) return json({}, 404);
    const route = routes[hit];
    return typeof route === 'function' ? (route as () => Response)() : json(route);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export { json };

/** jsdom has no layout: say whether the window is narrower than 640 px. */
export function stubWidth(narrow: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: narrow,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}
