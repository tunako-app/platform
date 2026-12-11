import { Inject, Injectable } from '@nestjs/common';
import {
  type AuthUser,
  type Card,
  type CardProvider,
  Db,
  Fga,
  ForbiddenRefError,
  MENTION_RE,
  MissingRefError,
  parseUrn,
  TUNAKO_CONFIG,
  type TunakoConfig,
  urnToUrl,
} from '@tunako-poc/server';

/**
 * Cards for `chat:message` and `chat:channel`. Both are gated by membership of the channel (OpenFGA
 * `member`), so a message of #direction is a restricted card for Carol: no title, no preview.
 * Instantiated inside the kit module: only kit providers are injected.
 */
@Injectable()
export class ChatCards implements CardProvider {
  constructor(
    private readonly db: Db,
    private readonly fga: Fga,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  async describe(urn: string, user: AuthUser): Promise<Card> {
    const p = parseUrn(urn);
    const url = urnToUrl(urn, this.cfg.appUrls.chat);
    if (p?.type === 'channel') {
      if (!(await this.isMember(user, p.id))) throw new ForbiddenRefError();
      const { rows } = await this.db.query<{ name: string }>('SELECT name FROM channels WHERE id = $1', [
        p.id,
      ]);
      if (rows.length === 0) throw new MissingRefError();
      return { urn, app: 'chat', type: 'channel', title: `#${rows[0].name}`, subtitle: 'Channel', url };
    }
    if (p?.type === 'message' && /^[0-9a-f-]{36}$/.test(p.id)) {
      const { rows } = await this.db.query<{ text: string; channel_id: string; name: string }>(
        'SELECT m.text, m.channel_id, c.name FROM messages m JOIN channels c ON c.id = m.channel_id WHERE m.id = $1',
        [p.id],
      );
      if (rows.length === 0) throw new MissingRefError();
      if (!(await this.isMember(user, rows[0].channel_id))) throw new ForbiddenRefError();
      // A card shows `@bob`, not the stored `<@bob>` token (the card has no directory to look the name up in).
      const text = rows[0].text.replace(MENTION_RE, '@$1');
      return {
        urn,
        app: 'chat',
        type: 'message',
        title: text.slice(0, 80),
        subtitle: `#${rows[0].name}`,
        preview: text,
        url,
      };
    }
    throw new MissingRefError();
  }

  private isMember(user: AuthUser, channelId: string): Promise<boolean> {
    return this.fga.check(`user:${user.id}`, 'member', `channel:${channelId}`);
  }
}
