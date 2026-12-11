import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AppName } from '@tunako-poc/contracts/urn';
import { type User, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchConfig, type TunakoWebConfig } from './config';

export interface TunakoSession {
  config: TunakoWebConfig;
  manager: UserManager;
  user: User;
}

const SessionContext = createContext<TunakoSession | null>(null);

/** Everything the root does once per page load, memoized so React StrictMode's double effect is harmless. */
let booting: Promise<TunakoSession | null> | undefined;

function boot(): Promise<TunakoSession | null> {
  booting ??= (async () => {
    const config = await fetchConfig();
    const origin = window.location.origin;
    const manager = new UserManager({
      authority: config.issuer,
      client_id: config.clientId,
      redirect_uri: `${origin}/callback`,
      post_logout_redirect_uri: `${origin}/`,
      response_type: 'code', // PKCE (S256) is on by default for the code flow
      scope: 'openid profile email',
      // The one audience of every Tunako POC token. Sent on the authorize request AND the token request.
      extraQueryParams: { resource: config.resource },
      extraTokenParams: { resource: config.resource },
      userStore: new WebStorageStateStore({ store: window.localStorage }),
      automaticSilentRenew: false,
    });
    if (window.location.pathname === '/callback') {
      const user = await manager.signinRedirectCallback();
      const back = typeof user.state === 'string' && user.state.startsWith('/') ? user.state : '/';
      window.history.replaceState(null, '', back);
      return { config, manager, user };
    }
    const user = await manager.getUser();
    if (user && !user.expired) return { config, manager, user };
    // Not signed in here (or token expired): go to Tunako ID. If the ID session is alive (SSO) it
    // comes straight back with a code, no login form.
    await manager.signinRedirect({ state: `${window.location.pathname}${window.location.search}` });
    return null; // the page is navigating away
  })();
  return booting;
}

/**
 * Root of every Tunako SPA. Loads `/config.json`, runs the OIDC code + PKCE flow against Tunako ID
 * (redirecting to sign in when needed, handling `/callback`), then renders `children` inside a
 * TanStack `QueryClientProvider`. Children only render once a user is signed in, so `useUser()` never
 * returns null.
 */
export function TunakoApp({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<TunakoSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } }),
  );

  useEffect(() => {
    boot()
      .then(setSession)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  if (error) {
    return (
      <main className="tk-boot" role="alert">
        <h1>Sign-in failed</h1>
        <p>{error}</p>
        <button
          type="button"
          className="tk-btn"
          onClick={() => {
            window.history.replaceState(null, '', '/');
            window.location.reload();
          }}
        >
          Try again
        </button>
      </main>
    );
  }
  if (!session) {
    return (
      <main className="tk-boot" aria-busy="true">
        <p>Signing in...</p>
      </main>
    );
  }
  return (
    <SessionContext.Provider value={session}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </SessionContext.Provider>
  );
}

function useSession(): TunakoSession {
  const s = useContext(SessionContext);
  if (!s) throw new Error('Tunako hooks must be used inside <TunakoApp>');
  return s;
}

export function useConfig(): TunakoWebConfig {
  return useSession().config;
}

export interface TunakoUser {
  /** The `sub` claim: `alice`. */
  id: string;
  name: string;
  email?: string;
  org: string;
  accessToken: string;
  signOut: () => Promise<void>;
}

/** The signed-in user. `name` is "Alice Martin"; the UI shows "Signed in as <name>". */
export function useUser(): TunakoUser {
  const { user, manager, config } = useSession();
  const claims = decodeJwt(user.access_token);
  const profile = user.profile as Record<string, unknown>;
  const id = user.profile.sub;
  const signOut = useCallback(async () => {
    await manager.signoutRedirect({ post_logout_redirect_uri: `${window.location.origin}/` });
  }, [manager]);
  return useMemo(
    () => ({
      id,
      name: str(profile.name) ?? str(claims.name) ?? id,
      email: str(profile.email),
      org: str(profile.org) ?? str(claims.org) ?? config.org,
      accessToken: user.access_token,
      signOut,
    }),
    [
      id,
      profile.name,
      profile.email,
      profile.org,
      claims.name,
      claims.org,
      config.org,
      user.access_token,
      signOut,
    ],
  );
}

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

function decodeJwt(token: string): Record<string, unknown> {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return {};
  }
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`API ${status}`);
  }
}

/** Typed fetch against one app, with the bearer token. */
export interface Api {
  baseUrl: string;
  /** Raw fetch; resolves for any HTTP status (the card contract needs 403 and 404 bodies). */
  request(path: string, init?: RequestInit): Promise<Response>;
  /** GET and parse JSON; throws {@link ApiError} on a non-2xx status. */
  get<T>(path: string): Promise<T>;
  /** POST a JSON body and parse the JSON answer (204 gives undefined). */
  post<T>(path: string, body?: unknown): Promise<T>;
}

/** `useApi('tasks').post('/api/tasks', {...})`: the cross-app call from the browser with the user's token. */
export function useApi(app: AppName): Api {
  const { config, manager } = useSession();
  return useMemo(() => {
    const baseUrl = config.apps[app].replace(/\/$/, '');
    const request = async (path: string, init: RequestInit = {}) => {
      const user = await manager.getUser();
      if (!user || user.expired) {
        await manager.signinRedirect({ state: `${window.location.pathname}${window.location.search}` });
        throw new ApiError(401, null);
      }
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${user.access_token}`);
      if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
      const res = await fetch(`${baseUrl}${path}`, { ...init, headers });
      if (res.status === 401) {
        await manager.removeUser();
        await manager.signinRedirect({ state: `${window.location.pathname}${window.location.search}` });
      }
      return res;
    };
    const json = async <T,>(res: Response): Promise<T> => {
      const text = await res.text();
      const body = text ? JSON.parse(text) : undefined;
      if (!res.ok) throw new ApiError(res.status, body);
      return body as T;
    };
    return {
      baseUrl,
      request,
      get: async <T,>(path: string) => json<T>(await request(path)),
      post: async <T,>(path: string, body?: unknown) =>
        json<T>(
          await request(path, {
            method: 'POST',
            body: body === undefined ? undefined : JSON.stringify(body),
          }),
        ),
    };
  }, [app, config, manager]);
}
