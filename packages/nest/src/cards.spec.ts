import { type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CARD_PROVIDER,
  type CardProvider,
  ForbiddenRefError,
  MissingRefError,
  RefsController,
} from './cards';
import { TUNAKO_CONFIG } from './config';

const mine = (id: string) => `urn:tunako:acme:drive:file:${id}`;

const provider: CardProvider = {
  async describe(urn) {
    if (urn === mine('ok')) {
      return {
        urn,
        app: 'drive',
        type: 'file',
        title: 'Plan.md',
        url: `http://localhost:5103/r/${urn}`,
        preview: 'x'.repeat(400),
      };
    }
    if (urn === mine('secret')) throw new ForbiddenRefError();
    if (urn === mine('gone')) throw new MissingRefError();
    throw new Error('unexpected');
  },
};

describe('GET /refs/describe', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [RefsController],
      providers: [
        { provide: CARD_PROVIDER, useValue: provider },
        { provide: TUNAKO_CONFIG, useValue: { app: 'drive' } },
        {
          provide: APP_GUARD,
          useValue: {
            canActivate(ctx: { switchToHttp(): { getRequest(): { user?: unknown } } }) {
              ctx.switchToHttp().getRequest().user = { id: 'carol', name: 'Carol Petit', org: 'acme' };
              return true;
            },
          },
        },
      ],
    }).compile();
    app = mod.createNestApplication();
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });

  it('200 with the card, preview cut to 280 characters', async () => {
    const res = await request(app.getHttpServer())
      .get('/refs/describe')
      .query({ urn: mine('ok') });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ urn: mine('ok'), app: 'drive', type: 'file', title: 'Plan.md' });
    expect(res.body.preview).toHaveLength(280);
  });

  it('403 { urn, restricted: true } when the provider says forbidden, and no content leaks', async () => {
    const res = await request(app.getHttpServer())
      .get('/refs/describe')
      .query({ urn: mine('secret') });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ urn: mine('secret'), restricted: true });
  });

  it('404 { urn, missing: true } when the provider says missing', async () => {
    const res = await request(app.getHttpServer())
      .get('/refs/describe')
      .query({ urn: mine('gone') });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ urn: mine('gone'), missing: true });
  });

  it('404 for a URN owned by another app, 400 for a malformed one', async () => {
    const other = 'urn:tunako:acme:tasks:task:t1';
    const res = await request(app.getHttpServer()).get('/refs/describe').query({ urn: other });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ urn: other, missing: true });
    expect((await request(app.getHttpServer()).get('/refs/describe').query({ urn: 'nope' })).status).toBe(
      400,
    );
    expect((await request(app.getHttpServer()).get('/refs/describe')).status).toBe(400);
  });

  it('lets an unexpected provider error surface as 500', async () => {
    const res = await request(app.getHttpServer())
      .get('/refs/describe')
      .query({ urn: mine('boom') });
    expect(res.status).toBe(500);
  });
});
