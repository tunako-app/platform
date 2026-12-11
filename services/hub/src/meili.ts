import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Meilisearch } from 'meilisearch';

export const HUB_CONFIG = 'HUB_CONFIG';

export interface HubConfig {
  meiliUrl: string;
  /** Meilisearch index name (env MEILI_INDEX, default `objects`). */
  meiliIndex: string;
  /** Interval of the SSE comment that keeps proxies from closing an idle stream (env LIVE_HEARTBEAT_MS). */
  heartbeatMs: number;
}

export function loadHubConfig(env: NodeJS.ProcessEnv = process.env): HubConfig {
  return {
    meiliUrl: env.MEILI_URL ?? 'http://127.0.0.1:5177',
    meiliIndex: env.MEILI_INDEX ?? 'objects',
    heartbeatMs: Number(env.LIVE_HEARTBEAT_MS ?? 20_000),
  };
}

/** What the index stores (`id` is the primary key). */
export interface SearchDoc {
  id: string;
  urn: string;
  app: string;
  type: string;
  title: string;
  text?: string;
  state?: string;
}

/** The document id of a URN: its sha1, because Meilisearch ids only allow `[A-Za-z0-9_-]`. */
export const docId = (urn: string): string => createHash('sha1').update(urn).digest('hex');

type Enqueued = { waitTask: (o?: { timeout?: number }) => Promise<{ status: string; error: unknown }> };

/**
 * Thin wrapper over the Meilisearch index. Writes are asynchronous in Meilisearch (they return a task):
 * every write here waits for the task and throws if it did not succeed, so the event handler fails and
 * the event is redelivered instead of being acknowledged with nothing indexed.
 */
@Injectable()
export class Meili {
  readonly client: Meilisearch;

  constructor(@Inject(HUB_CONFIG) readonly cfg: HubConfig) {
    this.client = new Meilisearch({ host: cfg.meiliUrl });
  }

  get index() {
    return this.client.index<SearchDoc>(this.cfg.meiliIndex);
  }

  /** Creates the index if it is missing and applies the settings the hub's queries rely on. */
  async ensureIndex(): Promise<void> {
    await this.run(this.client.createIndex(this.cfg.meiliIndex, { primaryKey: 'id' }), true);
    await this.run(
      this.index.updateSettings({
        searchableAttributes: ['title', 'text'],
        filterableAttributes: ['app', 'type', 'state'],
        displayedAttributes: ['*'],
      }),
    );
  }

  /** Adds or replaces whole documents. */
  upsert(docs: SearchDoc[]): Promise<void> {
    return this.run(this.index.addDocuments(docs));
  }

  /** Merges the given fields into the existing document (creates it when missing). */
  merge(docs: Array<Pick<SearchDoc, 'id'> & Partial<SearchDoc>>): Promise<void> {
    return this.run(this.index.updateDocuments(docs));
  }

  /** Removes a document; one that is not there is not an error. */
  remove(id: string): Promise<void> {
    return this.run(this.index.deleteDocument(id));
  }

  private async run(enqueued: Enqueued, tolerateExisting = false): Promise<void> {
    const task = await enqueued.waitTask({ timeout: 30_000 });
    if (task.status === 'succeeded') return;
    if (tolerateExisting && JSON.stringify(task.error).includes('index_already_exists')) return;
    throw new Error(`meilisearch task ${task.status}: ${JSON.stringify(task.error)}`);
  }
}
