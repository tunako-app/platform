import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useApps } from './apps.js';
import { Icon } from './icons.js';
import { useLabels, usePaths } from './labels.js';
import { RefCard } from './refcard.js';
import { useApi, useConfig } from './session.js';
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
 * Global search: the input with its Ctrl K hint (Ctrl or Cmd + K focuses it), the hub's results as cards,
 * and a link to Home's full search page. `sheet` is the phone layout: results flow under the input
 * instead of floating over the page.
 */
export function SearchBox({ sheet = false }: { sheet?: boolean }) {
  const hub = useApi('hub');
  const labels = useLabels();
  const paths = usePaths();
  const config = useConfig();
  const { isEnabled } = useApps();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const term = useDebounced(q.trim(), 250);
  const inputId = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const { data, isFetching, isError } = useQuery({
    queryKey: ['search', term],
    queryFn: () => hub.get<SearchHit[]>(`/api/search?q=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
  });

  useDismiss(box, open && !sheet, () => setOpen(false));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const fullPage = isEnabled('home')
    ? `${config.apps.home}${paths.search}?q=${encodeURIComponent(term)}`
    : undefined;
  const showResults = (open || sheet) && term.length >= 2;

  return (
    <div className={sheet ? 'tk-search tk-search--sheet' : 'tk-search'} ref={box}>
      {/* biome-ignore lint/a11y/useSemanticElements: a <form role="search"> is the landmark pattern; <search> is not in React's typings */}
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setOpen(true);
        }}
      >
        <label htmlFor={inputId} className="tk-sr-only">
          {labels.searchLabel}
        </label>
        <span className="tk-search__icon">
          <Icon name="search" />
        </span>
        <input
          id={inputId}
          ref={input}
          type="search"
          className="tk-input tk-search__input"
          placeholder={labels.searchPlaceholder}
          autoComplete="off"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
        />
        {sheet ? null : <kbd className="tk-kbd">{labels.searchShortcut}</kbd>}
      </form>
      {showResults ? (
        <div
          className={sheet ? 'tk-search__results' : 'tk-popover'}
          data-testid="search-results"
          aria-live="polite"
        >
          {isFetching && !data ? <p className="tk-muted">{labels.searching}</p> : null}
          {isError ? <p className="tk-muted">{labels.searchUnavailable}</p> : null}
          {data && data.length === 0 ? <p className="tk-muted">{labels.noResults}</p> : null}
          {data && data.length > 0 ? (
            <ul className="tk-list">
              {data.map((hit) => (
                <li key={hit.urn}>
                  <RefCard urn={hit.urn} />
                </li>
              ))}
            </ul>
          ) : null}
          {fullPage ? (
            <a className="tk-search__all" href={fullPage}>
              {labels.seeAllResults}
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
