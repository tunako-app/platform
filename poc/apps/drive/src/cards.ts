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
import { formatSize, MIME_LABEL, UUID_RE } from './files';

/**
 * Card provider for `drive:file`. Instantiated by the kit module, so it only injects kit providers.
 * Access is checked with OpenFGA BEFORE the database is read: a user who may not view a file gets a
 * restricted answer that carries no name, no size and no preview, and cannot tell a file that exists
 * from one that does not (a non-existent file has no tuples, so it is "restricted" for everyone).
 */
@Injectable()
export class DriveCards implements CardProvider {
  constructor(
    private readonly db: Db,
    private readonly fga: Fga,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  async describe(urn: string, user: AuthUser): Promise<Card> {
    const p = parseUrn(urn);
    if (p?.type !== 'file') throw new MissingRefError();
    if (!(await this.fga.check(`user:${user.id}`, 'viewer', `file:${p.id}`))) throw new ForbiddenRefError();
    if (!UUID_RE.test(p.id)) throw new MissingRefError();
    const { rows } = await this.db.query<{ name: string; mime_type: string; size: number; head: Buffer }>(
      // 1200 bytes always cover 280 characters (4 bytes at most each); a cut multibyte tail decodes
      // to U+FFFD and is dropped by the slice below.
      'SELECT name, mime_type, size, substring(content from 1 for 1200) AS head FROM files WHERE id = $1',
      [p.id],
    );
    const row = rows[0];
    if (!row) throw new MissingRefError();
    return {
      urn,
      app: 'drive',
      type: 'file',
      title: row.name,
      subtitle: `${MIME_LABEL[row.mime_type] ?? row.mime_type}, ${formatSize(row.size)}`,
      url: `${this.cfg.appUrls.drive}/r/${urn}`,
      preview: row.head.toString('utf8').slice(0, 280),
    };
  }
}
