import { Inject, Injectable } from '@nestjs/common';
import {
  type AuthUser,
  type Card,
  type CardProvider,
  Db,
  Fga,
  ForbiddenRefError,
  MissingRefError,
  parseUrn,
  TUNAKO_CONFIG,
  type TunakoConfig,
} from '@tunako-poc/server';
import { dayLabel, UUID_RE } from './tasks.service';

/** The card of a task. OpenFGA is asked BEFORE the database, so a restricted task never leaks its title. */
@Injectable()
export class TaskCards implements CardProvider {
  constructor(
    private readonly db: Db,
    private readonly fga: Fga,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  async describe(urn: string, user: AuthUser): Promise<Card> {
    const p = parseUrn(urn);
    if (p?.type !== 'task' || !UUID_RE.test(p.id)) throw new MissingRefError();
    if (!(await this.fga.canView(user.id, urn))) throw new ForbiddenRefError();
    const { rows } = await this.db.query<{ title: string; state: 'open' | 'done'; due_on: string | null }>(
      'SELECT title, state, due_on FROM tasks WHERE id = $1',
      [p.id],
    );
    if (!rows[0]) throw new MissingRefError();
    const origin = new URL(this.cfg.appUrls.tasks).origin;
    return {
      urn,
      app: 'tasks',
      type: 'task',
      title: rows[0].title,
      subtitle: `${rows[0].state === 'done' ? 'Done' : 'Open'}${rows[0].due_on ? `, due ${dayLabel(rows[0].due_on)}` : ''}`,
      state: rows[0].state,
      url: `${origin}/r/${urn}`,
    };
  }
}
