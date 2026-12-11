import { Controller, Get, HttpException, HttpStatus, Inject, Query } from '@nestjs/common';
import { parseUrn } from '@tunako-poc/contracts';
import { TUNAKO_CONFIG, type TunakoConfig } from './config';
import { type AuthUser, CurrentUser } from './user';

/** The card contract of `openapi/refs.yaml`: what every app returns for `GET /api/refs/describe`. */
export interface Card {
  urn: string;
  app: string;
  type: string;
  title: string;
  subtitle?: string;
  state?: string;
  /** Where clicking the card goes: `<app public url>/r/<urn>`. */
  url: string;
  /** Short text, at most 280 characters (the kit truncates). */
  preview?: string;
}

/** Throw from `describe` when OpenFGA says the user may not view the object: becomes 403 `{ urn, restricted: true }`. */
export class ForbiddenRefError extends Error {}
/** Throw from `describe` when the object does not exist: becomes 404 `{ urn, missing: true }`. */
export class MissingRefError extends Error {}

/**
 * What an app implements to describe its own objects. Check access BEFORE existence (OpenFGA first:
 * a user who may not view an object must not learn whether it exists), and never put restricted
 * content in the error.
 */
export interface CardProvider {
  describe(urn: string, user: AuthUser): Promise<Card>;
}

export const CARD_PROVIDER = 'TUNAKO_CARD_PROVIDER';

@Controller('refs')
export class RefsController {
  constructor(
    @Inject(CARD_PROVIDER) private readonly cards: CardProvider,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  @Get('describe')
  async describe(@Query('urn') urn: string | undefined, @CurrentUser() user: AuthUser): Promise<Card> {
    const parsed = urn ? parseUrn(urn) : null;
    if (!urn || !parsed)
      throw new HttpException({ error: 'urn query parameter is not a valid URN' }, HttpStatus.BAD_REQUEST);
    // A URN of another app (or another org) is not ours to describe.
    if (parsed.app !== this.cfg.app || parsed.org !== user.org) {
      throw new HttpException({ urn, missing: true }, HttpStatus.NOT_FOUND);
    }
    try {
      const card = await this.cards.describe(urn, user);
      return card.preview && card.preview.length > 280
        ? { ...card, preview: card.preview.slice(0, 280) }
        : card;
    } catch (err) {
      if (err instanceof ForbiddenRefError)
        throw new HttpException({ urn, restricted: true }, HttpStatus.FORBIDDEN);
      if (err instanceof MissingRefError)
        throw new HttpException({ urn, missing: true }, HttpStatus.NOT_FOUND);
      throw err;
    }
  }
}
