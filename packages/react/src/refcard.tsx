import { useQuery } from '@tanstack/react-query';
import { APPS, isAppId } from '@tunako/contracts/apps';
import { parseUrn } from '@tunako/contracts/urn';
import { useApps } from './apps.js';
import { useApi } from './session.js';

/** The answer of `GET /api/refs/describe` (openapi/refs.yaml), 200 shape. */
export interface CardData {
  urn: string;
  app: string;
  type: string;
  title: string;
  subtitle?: string;
  state?: string;
  url: string;
  preview?: string;
}

export type CardResult =
  | { kind: 'ok'; card: CardData }
  | { kind: 'restricted' }
  | { kind: 'missing' }
  | { kind: 'unavailable' }
  /** The owning app is not enabled in this organization: nothing is fetched. */
  | { kind: 'disabled'; appName: string }
  | { kind: 'loading' };

/** The class that sets `--family`, the accent colour of the owning app's family. */
const familyOf = (app: string) => (isAppId(app) ? `tk-family-${APPS[app].family}` : '');

/** The card of a URN, fetched from the app that owns it (the browser calls it directly, with the user's token). */
export function useCard(urn: string): CardResult {
  const app = parseUrn(urn)?.app ?? '';
  const { isEnabled } = useApps();
  const api = useApi((isAppId(app) ? app : 'hub') as 'hub');
  const enabled = isEnabled(app);
  const { data, isPending } = useQuery<CardResult>({
    queryKey: ['card', urn],
    enabled: enabled && app !== '',
    staleTime: 10_000,
    retry: false,
    queryFn: async () => {
      try {
        const res = await api.request(`/api/refs/describe?urn=${encodeURIComponent(urn)}`);
        if (res.status === 200) return { kind: 'ok', card: await res.json() };
        if (res.status === 403) return { kind: 'restricted' };
        if (res.status === 404) return { kind: 'missing' };
        return { kind: 'unavailable' };
      } catch {
        return { kind: 'unavailable' };
      }
    },
  });
  if (app === '') return { kind: 'missing' };
  if (!enabled) return { kind: 'disabled', appName: isAppId(app) ? APPS[app].name : app };
  return isPending || !data ? { kind: 'loading' } : data;
}

function Lock() {
  return (
    <svg className="tk-card__lock" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path
        fill="currentColor"
        d="M8 1a3.5 3.5 0 0 0-3.5 3.5V6H4a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-.5V4.5A3.5 3.5 0 0 0 8 1Zm-2 3.5a2 2 0 1 1 4 0V6H6V4.5Z"
      />
    </svg>
  );
}

/** The plain card for every state but `ok`: a muted line of text. */
function Quiet({ urn, state, children }: { urn: string; state: string; children: string }) {
  return (
    <div
      className={`tk-card tk-card--${state === 'restricted' ? 'restricted' : 'missing'}`}
      data-testid="ref-card"
      data-state={state}
      data-urn={urn}
    >
      {state === 'restricted' ? <Lock /> : null}
      <span className="tk-card__body">
        <span className="tk-card__title">{children}</span>
      </span>
    </div>
  );
}

/**
 * A live card for any Tunako object, fetched from the app that owns the URN. Restricted objects show only
 * a lock (no title, no preview), a deleted one "No longer available", an object of a disabled app
 * "<App> is not enabled in this organization". `data-state` is
 * `loading | ok | restricted | missing | unavailable | disabled`, for tests.
 */
export function RefCard({ urn }: { urn: string }) {
  const result = useCard(urn);
  const app = parseUrn(urn)?.app ?? '';
  switch (result.kind) {
    case 'loading':
      return (
        <div
          className="tk-card tk-card--loading"
          data-testid="ref-card"
          data-state="loading"
          data-urn={urn}
          aria-busy="true"
        >
          Loading...
        </div>
      );
    case 'ok': {
      const { card } = result;
      return (
        <a
          className={`tk-card ${familyOf(app)}`}
          href={card.url}
          data-testid="ref-card"
          data-state="ok"
          data-urn={urn}
        >
          <span className="tk-card__body">
            <span className="tk-card__title">{card.title}</span>
            {card.subtitle || card.state ? (
              <span className="tk-card__meta">
                {card.state ? <span className="tk-badge">{card.state}</span> : null}
                {card.subtitle ? <span>{card.subtitle}</span> : null}
              </span>
            ) : null}
            {card.preview ? <span className="tk-card__preview">{card.preview}</span> : null}
          </span>
        </a>
      );
    }
    case 'restricted':
      return (
        <Quiet urn={urn} state="restricted">
          Restricted: you do not have access
        </Quiet>
      );
    case 'missing':
      return (
        <Quiet urn={urn} state="missing">
          No longer available
        </Quiet>
      );
    case 'disabled':
      return (
        <Quiet urn={urn} state="disabled">
          {`${result.appName} is not enabled in this organization`}
        </Quiet>
      );
    default:
      return (
        <Quiet urn={urn} state="unavailable">
          Unavailable right now
        </Quiet>
      );
  }
}

/**
 * The inline stand-in for a URN in a sentence (the raw URN never shows): the card's title, a lock and
 * "Restricted" when the reader may not see it, "Unavailable" when it is gone.
 */
export function RefChip({ urn }: { urn: string }) {
  const result = useCard(urn);
  const app = parseUrn(urn)?.app ?? '';
  if (result.kind === 'ok') {
    return (
      <a className={`tk-chip ${familyOf(app)}`} href={result.card.url} data-testid="ref-chip" data-state="ok">
        {result.card.title}
      </a>
    );
  }
  const text = {
    loading: '...',
    restricted: 'Restricted',
    missing: 'Unavailable',
    unavailable: 'Unavailable',
    disabled: `${'appName' in result ? result.appName : ''} is not enabled`,
  }[result.kind];
  return (
    <span className="tk-chip tk-chip--off" data-testid="ref-chip" data-state={result.kind}>
      {result.kind === 'restricted' ? <Lock /> : null}
      {text}
    </span>
  );
}
