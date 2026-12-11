import { useQuery } from '@tanstack/react-query';
import { RefCard } from './refcard.js';
import { useApi } from './session.js';

/** The answer of the hub's `GET /api/links?urn=` (openapi/hub.yaml). */
export interface LinksResult {
  outgoing: Array<{ urn: string; rel: string }>;
  incoming: Array<{ urn: string; rel: string }>;
}

function Group({ title, testId, edges }: { title: string; testId: string; edges: LinksResult['outgoing'] }) {
  if (edges.length === 0) return null;
  return (
    <div data-testid={testId}>
      <h3 className="tk-links__group">{title}</h3>
      <ul className="tk-list">
        {edges.map((l) => (
          <li key={`${l.rel}:${l.urn}`}>
            <span className="tk-links__rel">{l.rel}</span>
            <RefCard urn={l.urn} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * "Linked": everything the object cites ("Cites") and everything that cites it ("Cited by"), already
 * filtered on the hub by OpenFGA and by the enabled apps. Each end is a RefCard. The query key starts
 * with `links`, so `useLive` refreshes it when anything changes.
 */
export function LinksPanel({ urn }: { urn: string }) {
  const hub = useApi('hub');
  const { data, isPending, isError } = useQuery({
    queryKey: ['links', urn],
    queryFn: () => hub.get<LinksResult>(`/api/links?urn=${encodeURIComponent(urn)}`),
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
      {data ? <Group title="Cites" testId="links-outgoing" edges={data.outgoing} /> : null}
      {data ? <Group title="Cited by" testId="links-incoming" edges={data.incoming} /> : null}
    </section>
  );
}
