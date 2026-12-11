import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useApps } from './apps.js';
import { ForYou } from './inbox.js';
import { RefCard } from './refcard.js';
import { useApi, useConfig, useUser } from './session.js';
import { useDismiss } from './use-dismiss.js';

/** One hit of the hub's `GET /api/search?q=` (openapi/hub.yaml). */
export interface SearchHit {
  urn: string;
  app: string;
  type: string;
  title: string;
  snippet?: string;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * The shared Tunako bar: brand, app switcher (the enabled apps only), search (queries the hub, results are
 * cards in a popover), "For you", the user's name and Sign out. The same component on every app.
 */
export function TunakoBar() {
  const config = useConfig();
  const user = useUser();
  const hub = useApi('hub');
  const { apps, isEnabled } = useApps();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const term = useDebounced(q.trim(), 250);
  const inputId = useId();
  const box = useRef<HTMLDivElement>(null);

  const { data, isFetching, isError } = useQuery({
    queryKey: ['search', term],
    queryFn: () => hub.get<SearchHit[]>(`/api/search?q=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
  });

  useDismiss(box, open, () => setOpen(false));

  return (
    <header className="tk-bar" data-testid="tunako-bar">
      <a className="tk-bar__brand" href={isEnabled('home') ? config.apps.home : config.apps[config.app]}>
        <span className="tk-bar__word">Tunako</span>
      </a>
      <nav className="tk-bar__apps" aria-label="Apps">
        {apps.map((app) => (
          <a
            key={app.id}
            href={app.url}
            className={`tk-bar__app tk-family-${app.family}`}
            aria-current={config.app === app.id ? 'page' : undefined}
          >
            {app.name}
          </a>
        ))}
      </nav>
      <div className="tk-bar__search" ref={box}>
        {/* biome-ignore lint/a11y/useSemanticElements: a <form role="search"> is the landmark pattern; <search> is not in React's typings */}
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setOpen(true);
          }}
        >
          <label htmlFor={inputId} className="tk-sr-only">
            Search Tunako
          </label>
          <input
            id={inputId}
            type="search"
            className="tk-input"
            placeholder="Search"
            autoComplete="off"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
          />
        </form>
        {open && term.length >= 2 ? (
          <div className="tk-popover" data-testid="search-results" aria-live="polite">
            {isFetching && !data ? <p className="tk-muted">Searching...</p> : null}
            {isError ? <p className="tk-muted">Search is unavailable right now.</p> : null}
            {data && data.length === 0 ? <p className="tk-muted">No results.</p> : null}
            {data && data.length > 0 ? (
              <ul className="tk-list">
                {data.map((hit) => (
                  <li key={hit.urn}>
                    <RefCard urn={hit.urn} />
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="tk-bar__user">
        <ForYou />
        <span data-testid="bar-user">{user.name}</span>
        <button type="button" className="tk-btn tk-btn--ghost" onClick={() => void user.signOut()}>
          Sign out
        </button>
      </div>
    </header>
  );
}
