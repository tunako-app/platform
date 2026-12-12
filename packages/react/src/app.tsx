import type { PublicConfig } from '@tunako/contracts/wire';
import { type User, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { type ReactNode, useEffect, useState } from 'react';
import { useLive } from './live.js';
import { TunakoProvider, type TunakoSession } from './session.js';

/** Everything the root does once per page load, memoized so React StrictMode's double effect is harmless. */
let booting: Promise<TunakoSession | null> | undefined;

function boot(): Promise<TunakoSession | null> {
  booting ??= (async () => {
    const res = await fetch('/config.json');
    if (!res.ok) throw new Error(`/config.json returned ${res.status}`);
    const config: PublicConfig = await res.json();
    const origin = window.location.origin;
    const manager = new UserManager({
      authority: config.issuer,
      client_id: config.clientId,
      redirect_uri: `${origin}/callback`,
      post_logout_redirect_uri: `${origin}/`,
      response_type: 'code', // PKCE (S256) is on by default for the code flow
      scope: 'openid profile email',
      // The one audience of every Tunako token. Sent on the authorize request AND the token request.
      extraQueryParams: { resource: config.resource },
      extraTokenParams: { resource: config.resource },
      userStore: new WebStorageStateStore({ store: window.localStorage }),
      automaticSilentRenew: false,
    });
    const signIn = () =>
      manager.signinRedirect({ state: `${window.location.pathname}${window.location.search}` });
    if (window.location.pathname === '/callback') {
      const user = await manager.signinRedirectCallback();
      const back = typeof user.state === 'string' && user.state.startsWith('/') ? user.state : '/';
      window.history.replaceState(null, '', back);
      return sessionOf(config, manager, user, signIn);
    }
    const user = await manager.getUser();
    if (user && !user.expired) return sessionOf(config, manager, user, signIn);
    // Not signed in here (or token expired): go to Tunako ID. If its session is alive (SSO) it comes
    // straight back with a code, no login form.
    await signIn();
    return null; // the page is navigating away
  })();
  return booting;
}

function sessionOf(
  config: PublicConfig,
  manager: UserManager,
  user: User,
  signIn: () => Promise<void>,
): TunakoSession {
  const profile = user.profile as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
  const id = user.profile.sub;
  return {
    config,
    user: {
      id,
      name: text(profile.name) ?? id,
      email: text(profile.email),
      org: text(profile.org) ?? config.org,
      role: text(profile.role),
      signOut: () => manager.signoutRedirect({ post_logout_redirect_uri: `${window.location.origin}/` }),
    },
    async getToken() {
      const current = await manager.getUser();
      if (!current || current.expired) {
        await signIn();
        throw new Error('signing in again');
      }
      return current.access_token;
    },
    async expired() {
      await manager.removeUser();
      await signIn();
    },
  };
}

/** Keeps the page in step with the rest of the suite: one stream per page, see {@link useLive}. */
function Live() {
  useLive();
  return null;
}

/**
 * Root of every Tunako SPA. Loads `/config.json`, runs the OIDC code + PKCE flow against Tunako ID
 * (redirecting to sign in when needed, handling `/callback`), then renders `children` inside a TanStack
 * query client, with the live stream connected. Children only render once a user is signed in, so
 * `useUser()` never fails.
 */
export function TunakoApp({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<TunakoSession | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    <TunakoProvider session={session}>
      <Live />
      {children}
    </TunakoProvider>
  );
}
