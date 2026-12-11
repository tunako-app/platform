import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { OpenFgaClient } from '@openfga/sdk';
import { fgaObjectOf } from '@tunako-poc/contracts';
import { TUNAKO_CONFIG, type TunakoConfig } from './config';

/** An OpenFGA tuple, in OpenFGA's own notation: `{ user: 'user:alice', relation: 'viewer', object: 'file:abc' }`. */
export interface Tuple {
  user: string;
  relation: string;
  object: string;
}

/**
 * OpenFGA access. At boot it finds the store named OPENFGA_STORE_NAME with ListStores, WAITING for it
 * if `npm run seed` has not created it yet (up to FGA_WAIT_MS), then uses the store's latest model.
 *
 * The raw methods take OpenFGA strings (`user:alice`, `file:<id>`). `canView` / `filterViewable` take a
 * user id and URNs and pick the object type and the "may view" relation themselves (`viewer` for
 * message, task and file, `member` for channel).
 */
@Injectable()
export class Fga implements OnModuleInit {
  private readonly log = new Logger('Fga');
  private client?: Promise<OpenFgaClient>;

  constructor(@Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig) {}

  async onModuleInit(): Promise<void> {
    await this.ready();
  }

  /** Resolves with the store-bound client once the store exists. */
  ready(): Promise<OpenFgaClient> {
    this.client ??= this.findStore();
    return this.client;
  }

  private async findStore(): Promise<OpenFgaClient> {
    const deadline = Date.now() + this.cfg.fgaWaitMs;
    const lister = new OpenFgaClient({ apiUrl: this.cfg.openfgaUrl });
    let warned = false;
    for (;;) {
      try {
        const { stores } = await lister.listStores();
        const store = stores.find((s) => s.name === this.cfg.openfgaStoreName);
        if (store) {
          this.log.log(`using store ${store.name} (${store.id})`);
          return new OpenFgaClient({ apiUrl: this.cfg.openfgaUrl, storeId: store.id });
        }
        if (!warned)
          this.log.warn(`OpenFGA store "${this.cfg.openfgaStoreName}" not found: run \`npm run seed\``);
        warned = true;
      } catch (err) {
        if (!warned) this.log.warn(`OpenFGA not reachable (${(err as Error).message})`);
        warned = true;
      }
      if (Date.now() > deadline)
        throw new Error(`OpenFGA store "${this.cfg.openfgaStoreName}" not available`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  async check(user: string, relation: string, object: string): Promise<boolean> {
    const c = await this.ready();
    const { allowed } = await c.check({ user, relation, object });
    return allowed === true;
  }

  /** Checks many tuples (at most 10 in flight). Results are in the order of the input. */
  async batchCheck(checks: Tuple[]): Promise<boolean[]> {
    const results: boolean[] = new Array(checks.length).fill(false);
    let next = 0;
    const worker = async () => {
      for (let i = next++; i < checks.length; i = next++) {
        results[i] = await this.check(checks[i].user, checks[i].relation, checks[i].object);
      }
    };
    await Promise.all(Array.from({ length: Math.min(10, checks.length) }, worker));
    return results;
  }

  /** Writes tuples; one that already exists is not an error (idempotent). */
  async write(tuples: Tuple[]): Promise<void> {
    if (tuples.length === 0) return;
    const c = await this.ready();
    await c.write({ writes: tuples }, { conflict: { onDuplicateWrites: 'ignore' as never } });
  }

  async delete(tuples: Tuple[]): Promise<void> {
    if (tuples.length === 0) return;
    const c = await this.ready();
    await c.write({ deletes: tuples }, { conflict: { onMissingDeletes: 'ignore' as never } });
  }

  /** Ids (without the `type:` prefix) of every object of `type` the user has `relation` on. */
  async listObjects(user: string, relation: string, type: string): Promise<string[]> {
    const c = await this.ready();
    const { objects } = await c.listObjects({ user, relation, type });
    return objects.map((o) => o.slice(type.length + 1));
  }

  /** May this user view the object a URN points to? An unknown URN type is never viewable. */
  async canView(userId: string, urn: string): Promise<boolean> {
    const f = fgaObjectOf(urn);
    return f ? this.check(`user:${userId}`, f.relation, f.object) : false;
  }

  /** Keeps the URNs the user may view, in order. */
  async filterViewable(userId: string, urns: string[]): Promise<string[]> {
    const checks = urns.map((u) => {
      const f = fgaObjectOf(u);
      return { user: `user:${userId}`, relation: f?.relation ?? 'viewer', object: f?.object ?? 'none:none' };
    });
    const known = urns.map((u) => fgaObjectOf(u) !== null);
    const allowed = await this.batchCheck(checks.filter((_, i) => known[i]));
    let k = 0;
    return urns.filter((_, i) => known[i] && allowed[k++]);
  }
}
