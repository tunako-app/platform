import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AppName } from '@tunako/contracts/urn';
import type { PublicConfig } from '@tunako/contracts/wire';
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';

export interface TunakoUser {
  /** The `sub` claim: `alice`. */
  id: string;
  name: string;
  email?: string;
  org: string;
  /** The `role` claim of the ID token (`admin`, `member`...) when the identity provider sends one. */
  role?: string;
  signOut: () => Promise<void>;
}

/** What every hook needs, however the user signed in. `TunakoApp` builds it from OIDC; a test builds it by hand. */
export interface TunakoSession {
  config: PublicConfig;
  user: TunakoUser;
  /** The current access token (sends the user back to sign in when it has expired). */
  getToken: () => Promise<string>;
  /** Called on a 401: forgets the user and goes through sign-in again. */
  expired: () => Promise<void>;
}

const SessionContext = createContext<TunakoSession | null>(null);

/** Gives the hooks of this package a session and a TanStack query client. `TunakoApp` renders it for you. */
export function TunakoProvider({
  session,
  queryClient,
  children,
}: {
  session: TunakoSession;
  queryClient?: QueryClient;
  children: ReactNode;
}) {
  const [own] = useState(
    () => queryClient ?? new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } }),
  );
  return (
    <SessionContext.Provider value={session}>
      <QueryClientProvider client={own}>{children}</QueryClientProvider>
    </SessionContext.Provider>
  );
}

export function useSession(): TunakoSession {
  const s = useContext(SessionContext);
  if (!s) throw new Error('Tunako hooks must be used inside <TunakoApp>');
  return s;
}

/** `GET /config.json` of the app serving the page. */
export function useConfig(): PublicConfig {
  return useSession().config;
}

/** The signed-in user. */
export function useUser(): TunakoUser {
  return useSession().user;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`API ${status}`);
  }
}

/** Fetch against one app, with the bearer token. */
export interface Api {
  baseUrl: string;
  /** Raw fetch; resolves for any HTTP status (the card contract needs the 403 and 404 bodies). */
  request(path: string, init?: RequestInit): Promise<Response>;
  /** GET and parse JSON; throws {@link ApiError} on a non-2xx status. */
  get<T>(path: string): Promise<T>;
  /** POST a JSON body and parse the JSON answer (204 gives undefined). */
  post<T>(path: string, body?: unknown): Promise<T>;
  /** PUT a JSON body and parse the JSON answer. */
  put<T>(path: string, body?: unknown): Promise<T>;
  /** PATCH a JSON body and parse the JSON answer. */
  patch<T>(path: string, body?: unknown): Promise<T>;
  /** DELETE and parse the JSON answer (204 gives undefined). */
  del<T>(path: string): Promise<T>;
}

function apiOf(session: TunakoSession, app: AppName): Api {
  const baseUrl = (session.config.apps[app] ?? '').replace(/\/$/, '');
  const request = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${await session.getToken()}`);
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    const res = await fetch(`${baseUrl}${path}`, { ...init, headers });
    if (res.status === 401) await session.expired();
    return res;
  };
  const json = async <T,>(res: Response): Promise<T> => {
    const text = await res.text();
    const body = text ? JSON.parse(text) : undefined;
    if (!res.ok) throw new ApiError(res.status, body);
    return body as T;
  };
  const send = async <T,>(method: string, path: string, body?: unknown) =>
    json<T>(await request(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }));
  return {
    baseUrl,
    request,
    get: async <T,>(path: string) => json<T>(await request(path)),
    post: (path, body) => send('POST', path, body),
    put: (path, body) => send('PUT', path, body),
    patch: (path, body) => send('PATCH', path, body),
    del: (path) => send('DELETE', path),
  };
}

/** `useApi('tasks').post('/api/tasks', {...})`: the cross-app call from the browser with the user's token. */
export function useApi(app: AppName): Api {
  const session = useSession();
  return useMemo(() => apiOf(session, app), [app, session]);
}

/** Same as {@link useApi} for a list of apps only known at run time (the bar asks every app's `/api/todo`). */
export function useApiFor(): (app: AppName) => Api {
  const session = useSession();
  return useMemo(() => (app) => apiOf(session, app), [session]);
}
