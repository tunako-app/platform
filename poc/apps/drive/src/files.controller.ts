import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  type AuthUser,
  CurrentUser,
  Db,
  Fga,
  Outbox,
  TUNAKO_CONFIG,
  type TunakoConfig,
} from '@tunako-poc/server';
import type { Response } from 'express';
import { Directory } from './directory';
import {
  ALLOWED_MIME,
  type FileDto,
  type FileRow,
  fileUrn,
  MAX_BYTES,
  TEXT_CONTENT_CHARS,
  toDto,
  UUID_RE,
} from './files';

interface CreateBody {
  name?: unknown;
  content?: unknown;
  mimeType?: unknown;
}

const COLUMNS = 'id, name, owner_id, mime_type, size, created_at';

@Controller('files')
export class FilesController {
  constructor(
    private readonly db: Db,
    private readonly fga: Fga,
    private readonly outbox: Outbox,
    private readonly directory: Directory,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  @Post()
  async create(@Body() body: CreateBody, @CurrentUser() user: AuthUser): Promise<FileDto> {
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 200) throw new BadRequestException('name must be 1 to 200 characters');
    if (typeof body?.content !== 'string') throw new BadRequestException('content must be a string');
    const content = body.content;
    if (content.includes('\u0000')) throw new BadRequestException('only text files are accepted');
    const mimeType = this.mimeOf(body.mimeType, name);
    const buf = Buffer.from(content, 'utf8');
    if (buf.length > MAX_BYTES) throw new BadRequestException('a file may be at most 1 MB');

    const row = await this.db.tx(async (c) => {
      const { rows } = await c.query<FileRow>(
        `INSERT INTO files (name, owner_id, mime_type, size, content) VALUES ($1, $2, $3, $4, $5) RETURNING ${COLUMNS}`,
        [name, user.id, mimeType, buf.length, buf],
      );
      const created = rows[0];
      const urn = fileUrn(this.cfg.org, created.id);
      await this.outbox.add(
        c,
        'app.tunako.drive.file.created',
        urn,
        {
          fileUrn: urn,
          name,
          ownerId: user.id,
          mimeType,
          size: buf.length,
          textContent: content.slice(0, TEXT_CONTENT_CHARS),
          refs: [],
        },
        user.id,
      );
      return created;
    });
    // Shortcut (written down in the README): the tuple is written after the commit, not through the
    // outbox. Until it lands the owner cannot see the file; the call only returns once it has.
    await this.fga.write([{ user: `user:${user.id}`, relation: 'owner', object: `file:${row.id}` }]);
    return toDto(row, this.cfg.org, user.id);
  }

  @Get()
  async list(@CurrentUser() user: AuthUser): Promise<FileDto[]> {
    const ids = (await this.fga.listObjects(`user:${user.id}`, 'viewer', 'file')).filter((i) =>
      UUID_RE.test(i),
    );
    if (ids.length === 0) return [];
    const { rows } = await this.db.query<FileRow>(
      `SELECT ${COLUMNS} FROM files WHERE id = ANY($1::uuid[]) ORDER BY created_at DESC, id`,
      [ids],
    );
    return rows.map((r) => toDto(r, this.cfg.org, user.id));
  }

  @Get(':id')
  async get(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<FileDto> {
    const row = await this.viewable(id, user, COLUMNS);
    return toDto(row, this.cfg.org, user.id);
  }

  @Get(':id/content')
  async content(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const row = await this.viewable<FileRow & { content: Buffer }>(id, user, `${COLUMNS}, content`);
    res.type(`${row.mime_type}; charset=utf-8`);
    return row.content.toString('utf8');
  }

  @Post(':id/share')
  @HttpCode(204)
  async share(
    @Param('id') id: string,
    @Body() body: { userId?: unknown },
    @CurrentUser() user: AuthUser,
    @Req() req: { headers: Record<string, string | undefined> },
  ): Promise<void> {
    // Owner only. Checked first, so a stranger learns nothing about a file or about the directory.
    if (!UUID_RE.test(id) || !(await this.fga.check(`user:${user.id}`, 'owner', `file:${id}`))) {
      throw new ForbiddenException('only the owner may share a file');
    }
    const target = typeof body?.userId === 'string' ? body.userId : '';
    if (!target) throw new BadRequestException('userId is required');
    if (target === user.id) throw new BadRequestException('you already own this file');
    let users: Array<{ id: string }>;
    try {
      users = await this.directory.list(req.headers.authorization ?? '');
    } catch (err) {
      throw new BadRequestException(`user directory unavailable: ${(err as Error).message}`);
    }
    if (!users.some((u) => u.id === target)) throw new BadRequestException('unknown user');

    const tuple = { user: `user:${target}`, relation: 'reader', object: `file:${id}` };
    if (await this.fga.check(tuple.user, 'reader', tuple.object)) return; // already shared: no second event
    await this.fga.write([tuple]);
    const urn = fileUrn(this.cfg.org, id);
    await this.db.tx((c) =>
      this.outbox.add(
        c,
        'app.tunako.drive.file.shared',
        urn,
        { fileUrn: urn, userId: target, refs: [] },
        user.id,
      ),
    );
  }

  /** OpenFGA first (403 for anyone who may not view, existing file or not), then the row (404). */
  private async viewable<T extends FileRow>(id: string, user: AuthUser, columns: string): Promise<T> {
    if (!UUID_RE.test(id) || !(await this.fga.check(`user:${user.id}`, 'viewer', `file:${id}`))) {
      throw new ForbiddenException('you do not have access to this file');
    }
    const { rows } = await this.db.query<T>(`SELECT ${columns} FROM files WHERE id = $1`, [id]);
    if (!rows[0]) throw new NotFoundException('file not found');
    return rows[0];
  }

  private mimeOf(given: unknown, name: string): string {
    if (given === undefined || given === null || given === '') {
      return name.toLowerCase().endsWith('.md') ? 'text/markdown' : 'text/plain';
    }
    if (typeof given !== 'string' || !(ALLOWED_MIME as readonly string[]).includes(given)) {
      throw new BadRequestException(`only ${ALLOWED_MIME.join(' and ')} files are accepted`);
    }
    return given;
  }
}
