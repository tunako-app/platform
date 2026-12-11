import { useQuery } from '@tanstack/react-query';
import { useApi } from './auth';
import { RefCard } from './refcard';

/** The answer of the hub's `GET /api/links?urn=` (openapi/hub.yaml). */
export interface LinksResult {
  outgoing: Array<{ urn: string; rel: string }>;
  incoming: Array<{ urn: string; rel: string }>;
}

/**
 * "Linked": everything the object cites ("Cites") and everything that cites it ("Cited by"), already
 * filtered by OpenFGA on the hub. Each end is a RefCard from its owning app. Polls every 3 s because
 * edges arrive asynchronously through the event stream.
 */
export function LinksPanel({ urn }: { urn: string }) {
  const hub = useApi('hub');
  const { data, isPending, isError } = useQuery({
    queryKey: ['links', urn],
    queryFn: () => hub.get<LinksResult>(`/api/links?urn=${encodeURIComponent(urn)}`),
    refetchInterval: 3000,
  });
  const empty = data && data.outgoing.length === 0 && data.incoming.length === 0;
  return (
    <section className="tk-links" aria-labelledby="tk-links-title" data-testid="links-panel">
      <h2 id="tk-links-title" className="tk-links__title">
        Linked
      </h2>
      {isPending ? <p className="tk-muted">Loading links...</p> : null}
      {isError ? <p className="tk-muted">Links are unavailable right now.</p> : null}
      {empty ? <p className="tk-muted">Nothing is linked to this yet.</p> : null}
      {data && data.outgoing.length > 0 ? (
        <div data-testid="links-outgoing">
          <h3 className="tk-links__group">Cites</h3>
          <ul className="tk-list">
            {data.outgoing.map((l) => (
              <li key={`${l.rel}:${l.urn}`}>
                <span className="tk-links__rel">{l.rel}</span>
                <RefCard urn={l.urn} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {data && data.incoming.length > 0 ? (
        <div data-testid="links-incoming">
          <h3 className="tk-links__group">Cited by</h3>
          <ul className="tk-list">
            {data.incoming.map((l) => (
              <li key={`${l.rel}:${l.urn}`}>
                <span className="tk-links__rel">{l.rel}</span>
                <RefCard urn={l.urn} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
