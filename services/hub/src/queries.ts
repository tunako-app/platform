import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Apps, Db, Fga, isUrn, parseUrn } from '@tunako/nest';
import type { Edge } from './consumers';
import { Meili } from './meili';

export interface Links {
  outgoing: Edge[];
  incoming: Edge[];
}

export interface Hit {
  urn: string;
  app: string;
  type: string;
  title: string;
  snippet?: string;
}

export interface InboxItem {
  id: number;
  reason: 'mention' | 'assigned' | 'message';
  actorId: string;
  urn: string;
  createdAt: string;
  read: boolean;
}

const FETCH_LIMIT = 50;
const RETURN_LIMIT = 20;

/**
 * Every answer drops what belongs to an app that is not enabled. The data stays in place (see
 * consumers.ts), so enabling the app later brings it back.
 */
@Injectable()
export class Queries {
  constructor(
    private readonly db: Db,
    private readonly fga: Fga,
    private readonly meili: Meili,
    private readonly apps: Apps,
  ) {}

  private enabled(urn: string): boolean {
    const app = parseUrn(urn)?.app;
    return app !== undefined && this.apps.isEnabled(app);
  }

  /** Both directions of an object's edges, keeping only the ends `userId` may view in an enabled app. */
  async links(userId: string, urn: string): Promise<Links> {
    if (!isUrn(urn)) throw new BadRequestException('urn must be a Tunako URN');
    if (!(await this.fga.canView(userId, urn))) throw new ForbiddenException('You may not view this object');
    if (!this.enabled(urn)) return { outgoing: [], incoming: [] };
    const out = await this.db.query<{ to_urn: string; rel: string }>(
      'SELECT to_urn, rel FROM edges WHERE from_urn = $1 ORDER BY created_at, to_urn, rel',
      [urn],
    );
    const inc = await this.db.query<{ from_urn: string; rel: string }>(
      'SELECT from_urn, rel FROM edges WHERE to_urn = $1 ORDER BY created_at, from_urn, rel',
      [urn],
    );
    const outgoing = out.rows.map((r) => ({ urn: r.to_urn, rel: r.rel }));
    const incoming = inc.rows.map((r) => ({ urn: r.from_urn, rel: r.rel }));
    return {
      outgoing: await this.visible(userId, outgoing),
      incoming: await this.visible(userId, incoming),
    };
  }

  private async visible(userId: string, edges: Edge[]): Promise<Edge[]> {
    const inEnabled = edges.filter((e) => this.enabled(e.urn));
    const allowed = new Set(await this.fga.filterViewable(userId, [...new Set(inEnabled.map((e) => e.urn))]));
    return inEnabled.filter((e) => allowed.has(e.urn));
  }

  /** Meilisearch (50, enabled apps only), then OpenFGA, then the first 20 allowed. */
  async search(userId: string, q: string): Promise<Hit[]> {
    const term = (q ?? '').trim();
    if (!term) return [];
    const res = await this.meili.index.search(term, {
      limit: FETCH_LIMIT,
      // In the query, not after it, so hidden documents do not use up the 50.
      filter: `app IN [${this.apps.enabled.map((a) => JSON.stringify(a)).join(', ')}]`,
      attributesToRetrieve: ['urn', 'app', 'type', 'title'],
      attributesToCrop: ['text'],
      cropLength: 20,
      attributesToHighlight: ['title', 'text'],
      highlightPreTag: '<mark>',
      highlightPostTag: '</mark>',
    });
    const allowed = new Set(
      await this.fga.filterViewable(
        userId,
        res.hits.map((h) => h.urn),
      ),
    );
    return res.hits
      .filter((h) => allowed.has(h.urn))
      .slice(0, RETURN_LIMIT)
      .map((h) => {
        const f = (h as { _formatted?: { text?: string; title?: string } })._formatted;
        // A hit that matched on the title only has no match in `text`: fall back to the highlighted title.
        const snippet = f?.text?.includes('<mark>') ? f.text : (f?.title ?? f?.text);
        return { urn: h.urn, app: h.app, type: h.type, title: h.title, ...(snippet ? { snippet } : {}) };
      });
  }

  /** The user's inbox, newest first (latest 50), without the items of a disabled app. */
  async inbox(userId: string): Promise<InboxItem[]> {
    const { rows } = await this.db.query(
      `SELECT id::int, reason, actor_id AS "actorId", object_urn AS urn, created_at AS "createdAt",
              read_at IS NOT NULL AS read
       FROM inbox_items
       WHERE user_id = $1 AND split_part(object_urn, ':', 4) = ANY($2)
       ORDER BY created_at DESC, id DESC LIMIT 50`,
      [userId, this.apps.enabled],
    );
    return rows as InboxItem[];
  }

  async markInboxRead(userId: string): Promise<void> {
    await this.db.query('UPDATE inbox_items SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [
      userId,
    ]);
  }
}
