import { useQuery } from '@tanstack/react-query';
import { parseUrn } from '@tunako-poc/contracts/urn';
import { useApi } from './auth';
import { appMeta } from './marks';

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
  | { kind: 'unavailable' };

/** Fetches the card from the owning app (the browser calls it directly, with the user's token). */
export function useCard(urn: string) {
  const owner = parseUrn(urn)?.app;
  const api = useApi((owner ?? 'hub') as 'chat');
  return useQuery<CardResult>({
    queryKey: ['card', urn],
    staleTime: 10_000,
    retry: false,
    queryFn: async () => {
      if (!owner) return { kind: 'missing' };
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

/**
 * A live card for any Tunako object: fetched from the app that owns the URN. Restricted objects show
 * only a lock and "Restricted: you do not have access" (no title, no preview). Click opens the object.
 * `data-state` is `loading | ok | restricted | missing | unavailable`, for tests.
 */
export function RefCard({ urn }: { urn: string }) {
  const { data, isPending } = useCard(urn);
  const owner = parseUrn(urn)?.app ?? '';
  const meta = appMeta(owner);

  if (isPending) {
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
  }
  if (data?.kind === 'ok') {
    const { card } = data;
    return (
      <a
        className="tk-card"
        href={card.url}
        data-testid="ref-card"
        data-state="ok"
        data-urn={urn}
        style={{ '--family': meta?.color } as React.CSSProperties}
      >
        {meta ? <img className="tk-card__mark" src={meta.mark} alt="" width={20} height={20} /> : null}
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
  if (data?.kind === 'restricted') {
    return (
      <div
        className="tk-card tk-card--restricted"
        data-testid="ref-card"
        data-state="restricted"
        data-urn={urn}
      >
        <Lock />
        <span className="tk-card__body">
          <span className="tk-card__title">Restricted: you do not have access</span>
        </span>
      </div>
    );
  }
  if (data?.kind === 'missing') {
    return (
      <div className="tk-card tk-card--missing" data-testid="ref-card" data-state="missing" data-urn={urn}>
        <span className="tk-card__body">
          <span className="tk-card__title">No longer available</span>
        </span>
      </div>
    );
  }
  return (
    <div className="tk-card tk-card--missing" data-testid="ref-card" data-state="unavailable" data-urn={urn}>
      <span className="tk-card__body">
        <span className="tk-card__title">Unavailable right now</span>
      </span>
    </div>
  );
}

/**
 * The inline stand-in for a URN in a sentence (the raw URN or URL never shows): the owning app's mark and
 * the card's title, a lock and "Restricted" when the reader may not see it, "Unavailable" when it is gone.
 */
export function RefChip({ urn }: { urn: string }) {
  const { data } = useCard(urn);
  const meta = appMeta(parseUrn(urn)?.app ?? '');
  const state = data?.kind ?? 'loading';
  const style = { '--family': meta?.color } as React.CSSProperties;
  if (data?.kind === 'ok') {
    return (
      <a className="tk-chip" href={data.card.url} data-testid="ref-chip" data-state="ok" style={style}>
        {meta ? <img src={meta.mark} alt="" width={14} height={14} /> : null}
        {data.card.title}
      </a>
    );
  }
  return (
    <span className="tk-chip tk-chip--off" data-testid="ref-chip" data-state={state}>
      {state === 'restricted' ? <Lock /> : null}
      {{ restricted: 'Restricted', loading: '...' }[state as string] ?? 'Unavailable'}
    </span>
  );
}
