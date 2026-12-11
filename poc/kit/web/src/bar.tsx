import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useApi, useConfig, useUser } from './auth';
import { APP_META, tunakoMark } from './marks';
import { RefCard } from './refcard';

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
 * The shared Tunako bar: mark, app switcher (Chat, Tasks, Drive), the search box (queries the hub,
 * results are cards in a popover), the user's name and Sign out. The same component on every app.
 */
export function TunakoBar() {
  const config = useConfig();
  const user = useUser();
  const hub = useApi('hub');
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

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  return (
    <header className="tk-bar" data-testid="tunako-bar">
      <a className="tk-bar__brand" href={config.apps.chat} aria-label="Tunako">
        <img src={tunakoMark} alt="" width={28} height={28} />
        <span className="tk-bar__word">Tunako</span>
      </a>
      <nav className="tk-bar__apps" aria-label="Apps">
        {(Object.keys(APP_META) as Array<keyof typeof APP_META>).map((app) => (
          <a
            key={app}
            href={config.apps[app]}
            className="tk-bar__app"
            aria-current={config.app === app ? 'page' : undefined}
            style={{ '--family': APP_META[app].color } as React.CSSProperties}
          >
            <img src={APP_META[app].mark} alt="" width={18} height={18} />
            {APP_META[app].label}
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
            placeholder="Search messages, tasks, files"
            autoComplete="off"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
            }}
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
        <span data-testid="bar-user">{user.name}</span>
        <button type="button" className="tk-btn tk-btn--ghost" onClick={() => void user.signOut()}>
          Sign out
        </button>
      </div>
    </header>
  );
}
