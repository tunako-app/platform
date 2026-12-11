import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  Db,
  Fga,
  formatUrn,
  isUrn,
  Outbox,
  TUNAKO_CONFIG,
  type TunakoConfig,
} from '@tunako-poc/server';

/** The Task shape of `openapi/tasks.yaml`. */
export interface Task {
  id: string;
  urn: string;
  title: string;
  state: 'open' | 'done';
  createdBy: string;
  assigneeId: string | null;
  sourceUrn: string | null;
  /** YYYY-MM-DD, or null. */
  dueOn: string | null;
  createdAt: string;
  completedAt: string | null;
  completedBy: string | null;
}

export interface TaskRow {
  id: string;
  title: string;
  created_by: string;
  assignee_id: string | null;
  state: 'open' | 'done';
  source_urn: string | null;
  due_on: string | null;
  created_at: Date;
  completed_at: Date | null;
  completed_by: string | null;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `YYYY-MM-DD` that is a real calendar day (2026-02-30 is not). */
export function isDay(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
}

/** "Thu 17 Dec": how a due day reads on a card. */
export const dayLabel = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

export function taskUrn(org: string, id: string): string {
  return formatUrn({ org, app: 'tasks', type: 'task', id });
}

@Injectable()
export class TasksService {
  constructor(
    private readonly db: Db,
    private readonly outbox: Outbox,
    private readonly fga: Fga,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  private toTask(r: TaskRow): Task {
    return {
      id: r.id,
      urn: taskUrn(this.cfg.org, r.id),
      title: r.title,
      state: r.state,
      createdBy: r.created_by,
      assigneeId: r.assignee_id,
      sourceUrn: r.source_urn,
      dueOn: r.due_on,
      createdAt: r.created_at.toISOString(),
      completedAt: r.completed_at?.toISOString() ?? null,
      completedBy: r.completed_by,
    };
  }

  /** Validates the body of POST /api/tasks; returns the cleaned values or throws 400. */
  private validate(body: unknown): {
    title: string;
    assigneeId: string | null;
    sourceUrn: string | null;
    dueOn: string | null;
  } {
    const b = (body ?? {}) as Record<string, unknown>;
    const errors: string[] = [];
    const title = typeof b.title === 'string' ? b.title.trim() : '';
    if (title.length < 1 || title.length > 200) errors.push('title must be 1 to 200 characters');
    let assigneeId: string | null = null;
    if (b.assigneeId !== undefined && b.assigneeId !== null) {
      if (typeof b.assigneeId !== 'string' || b.assigneeId.length === 0 || b.assigneeId.length > 100)
        errors.push('assigneeId must be a non-empty string');
      else assigneeId = b.assigneeId;
    }
    let sourceUrn: string | null = null;
    if (b.sourceUrn !== undefined && b.sourceUrn !== null) {
      if (typeof b.sourceUrn !== 'string' || !isUrn(b.sourceUrn))
        errors.push('sourceUrn must be a valid URN');
      else sourceUrn = b.sourceUrn;
    }
    let dueOn: string | null = null;
    if (b.dueOn !== undefined && b.dueOn !== null) {
      if (typeof b.dueOn !== 'string' || !isDay(b.dueOn)) errors.push('dueOn must be a date, YYYY-MM-DD');
      else dueOn = b.dueOn;
    }
    if (errors.length > 0) throw new BadRequestException({ error: 'validation failed', details: errors });
    return { title, assigneeId, sourceUrn, dueOn };
  }

  async create(user: AuthUser, body: unknown): Promise<Task> {
    const { title, assigneeId, sourceUrn, dueOn } = this.validate(body);
    const id = randomUUID();
    const urn = taskUrn(this.cfg.org, id);
    const row = await this.db.tx(async (c) => {
      const { rows } = await c.query<TaskRow>(
        'INSERT INTO tasks (id, title, created_by, assignee_id, source_urn, due_on) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
        [id, title, user.id, assigneeId, sourceUrn, dueOn],
      );
      await this.outbox.add(
        c,
        'app.tunako.tasks.task.created',
        urn,
        {
          taskUrn: urn,
          title,
          createdBy: user.id,
          ...(assigneeId ? { assigneeId } : {}),
          ...(sourceUrn ? { sourceUrn } : {}),
          ...(dueOn ? { dueOn } : {}),
          refs: sourceUrn ? [{ urn: sourceUrn, rel: 'source' }] : [],
        },
        user.id,
      );
      return rows[0];
    });
    // After commit (a documented POC shortcut: production writes the tuple through the outbox).
    await this.fga.write([{ user: `organization:${this.cfg.org}`, relation: 'org', object: `task:${id}` }]);
    return this.toTask(row);
  }

  private async findRow(id: string): Promise<TaskRow | undefined> {
    if (!UUID_RE.test(id)) return undefined;
    const { rows } = await this.db.query<TaskRow>('SELECT * FROM tasks WHERE id = $1', [id]);
    return rows[0];
  }

  /** Access is checked BEFORE existence: a user who may not view a task must not learn whether it exists. */
  private async assertViewable(user: AuthUser, id: string): Promise<void> {
    if (!UUID_RE.test(id)) throw new NotFoundException({ error: 'task not found' });
    if (!(await this.fga.check(`user:${user.id}`, 'viewer', `task:${id}`)))
      throw new ForbiddenException({ error: 'you may not view this task' });
  }

  async get(user: AuthUser, id: string): Promise<Task> {
    await this.assertViewable(user, id);
    const row = await this.findRow(id);
    if (!row) throw new NotFoundException({ error: 'task not found' });
    return this.toTask(row);
  }

  async list(user: AuthUser): Promise<Task[]> {
    const ids = (await this.fga.listObjects(`user:${user.id}`, 'viewer', 'task')).filter((i) =>
      UUID_RE.test(i),
    );
    if (ids.length === 0) return [];
    const { rows } = await this.db.query<TaskRow>(
      'SELECT * FROM tasks WHERE id = ANY($1::uuid[]) ORDER BY created_at DESC, id',
      [ids],
    );
    return rows.map((r) => this.toTask(r));
  }

  /** Idempotent: completing a done task returns it unchanged and emits nothing. */
  async complete(user: AuthUser, id: string): Promise<Task> {
    await this.assertViewable(user, id);
    return this.db.tx(async (c) => {
      // The row lock serialises two concurrent completions: the second sees `done` and emits nothing.
      const { rows } = await c.query<TaskRow>('SELECT * FROM tasks WHERE id = $1 FOR UPDATE', [id]);
      const current = rows[0];
      if (!current) throw new NotFoundException({ error: 'task not found' });
      if (current.state === 'done') return this.toTask(current);
      const { rows: updated } = await c.query<TaskRow>(
        "UPDATE tasks SET state = 'done', completed_at = now(), completed_by = $2 WHERE id = $1 RETURNING *",
        [id, user.id],
      );
      const urn = taskUrn(this.cfg.org, id);
      await this.outbox.add(
        c,
        'app.tunako.tasks.task.completed',
        urn,
        {
          taskUrn: urn,
          title: current.title,
          completedBy: user.id,
          ...(current.source_urn ? { sourceUrn: current.source_urn } : {}),
          refs: current.source_urn ? [{ urn: current.source_urn, rel: 'source' }] : [],
        },
        user.id,
      );
      return this.toTask(updated[0]);
    });
  }
}
