import { Test } from '@nestjs/testing';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { Apps } from './apps';
import { loadConfig, TUNAKO_CONFIG } from './config';
import { HealthController } from './controllers';

const load = (env: NodeJS.ProcessEnv) => loadConfig({ app: 'chat', migrationsDir: '/x' }, env);

describe('TUNAKO_APPS', () => {
  it('enables every app when unset', () => {
    expect(load({}).enabledApps).toHaveLength(16);
  });

  it('adds what the listed apps require, and always id', () => {
    const cfg = load({ TUNAKO_APPS: 'sign,chat' });
    expect(cfg.enabledApps).toEqual(['chat', 'drive', 'home', 'id', 'sign']);
    expect(cfg.addedApps).toEqual(['drive']);
  });

  it('fails at boot on an unknown app', () => {
    expect(() => load({ TUNAKO_APPS: 'chat,mial' })).toThrow(/unknown apps: mial/);
  });
});

describe('Apps.isEnabled', () => {
  const apps = new Apps(load({ TUNAKO_APPS: 'chat' }));

  it('answers for apps of the manifest', () => {
    expect(apps.isEnabled('chat')).toBe(true);
    expect(apps.isEnabled('id')).toBe(true);
    expect(apps.isEnabled('docs')).toBe(false);
  });

  it('keeps the hub always on and refuses what is not an app', () => {
    expect(apps.isEnabled('hub')).toBe(true);
    expect(apps.isEnabled('invoicerr')).toBe(false);
  });
});

describe('GET /config.json', () => {
  it('lists the enabled apps next to the URLs', async () => {
    const cfg = load({ TUNAKO_APPS: 'docs' });
    const mod = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: TUNAKO_CONFIG, useValue: cfg }],
    }).compile();
    const app = mod.createNestApplication();
    await app.init();
    const res = await request(app.getHttpServer()).get('/config.json').expect(200);
    expect(res.body.enabled).toEqual(['docs', 'drive', 'home', 'id']);
    expect(res.body.apps.hub).toBe('http://localhost:5104');
    expect(res.body.clientId).toBe('chat-web');
    await app.close();
  });
});
