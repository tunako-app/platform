import { describe, expect, it } from 'vitest';
import {
  ALWAYS_ON,
  APP_IDS,
  APPS,
  type AppId,
  appsFromEnv,
  disableApp,
  isAppId,
  resolveApps,
} from './apps.js';

describe('the manifest', () => {
  it('has sixteen apps and only refers to apps it knows', () => {
    expect(APP_IDS).toHaveLength(16);
    for (const id of APP_IDS) {
      for (const other of [...APPS[id].requires, ...APPS[id].uses]) expect(isAppId(other)).toBe(true);
    }
  });

  it('has no cycle in `requires`', () => {
    const walk = (id: AppId, path: AppId[]) => {
      expect(path, `cycle: ${[...path, id].join(' -> ')}`).not.toContain(id);
      for (const next of APPS[id].requires) walk(next, [...path, id]);
    };
    for (const id of APP_IDS) walk(id, []);
  });

  it('never uses an app it already requires, nor itself', () => {
    for (const id of APP_IDS) {
      expect(APPS[id].uses).not.toContain(id);
      for (const r of APPS[id].requires) expect(APPS[id].uses).not.toContain(r);
    }
  });

  it('holds what the owner decided', () => {
    expect(APPS.devices.requires).toEqual(['vault', 'id']);
    expect(APPS.expenses.requires).toEqual(['drive']);
    expect(APPS.sign.requires).toEqual(['drive']);
    expect(APPS.mail.requires).toEqual(['drive']);
    expect(ALWAYS_ON).toEqual(['id', 'home']);
  });
});

describe('resolveApps', () => {
  it('always enables id and home', () => {
    expect(resolveApps(['chat'])).toEqual({ enabled: ['chat', 'home', 'id'], added: [], refused: [] });
  });

  it('enables what an app requires and says so', () => {
    expect(resolveApps(['sign'])).toEqual({
      enabled: ['drive', 'home', 'id', 'sign'],
      added: ['drive'],
      refused: [],
    });
  });

  it('follows requires transitively', () => {
    expect(resolveApps(['devices']).enabled).toEqual(['home', 'vault', 'id', 'devices']);
  });

  it('does not add what an app only uses', () => {
    expect(resolveApps(['crm']).enabled).toEqual(['crm', 'home', 'id']);
  });

  it('refuses names that are not apps, and keeps the rest', () => {
    expect(resolveApps(['chat', 'chatt', 'hub'])).toEqual({
      enabled: ['chat', 'home', 'id'],
      added: [],
      refused: ['chatt', 'hub'],
    });
  });

  it('answers in manifest order, whatever the order asked', () => {
    expect(resolveApps(['tasks', 'chat']).enabled).toEqual(['chat', 'tasks', 'home', 'id']);
  });

  it('is idempotent', () => {
    const once = resolveApps(['mail', 'expenses', 'devices']).enabled;
    expect(resolveApps(once).enabled).toEqual(once);
  });
});

describe('disableApp', () => {
  const all = [...APP_IDS];

  it('disables, in cascade, every app that requires it', () => {
    const r = disableApp(all, 'drive');
    expect(r.alsoDisabled).toEqual(['mail', 'docs', 'expenses', 'sign']);
    expect(r.enabled).not.toContain('mail');
    expect(r.enabled).toContain('chat');
  });

  it('cascades only on requires, never on uses', () => {
    expect(disableApp(all, 'chat').alsoDisabled).toEqual([]);
    expect(disableApp(all, 'vault').alsoDisabled).toEqual(['devices']);
  });

  it('reports only apps that were enabled', () => {
    expect(disableApp(['drive', 'id'], 'drive').alsoDisabled).toEqual([]);
  });

  it('refuses to disable id and home', () => {
    expect(() => disableApp(all, 'id')).toThrow(/always on/);
    expect(() => disableApp(all, 'home')).toThrow(/always on/);
  });

  it('leaves a set that resolves to itself', () => {
    const { enabled } = disableApp(all, 'drive');
    expect(resolveApps(enabled).added).toEqual([]);
  });
});

describe('appsFromEnv', () => {
  it('means every app when unset or blank', () => {
    expect(appsFromEnv(undefined).enabled).toEqual(APP_IDS);
    expect(appsFromEnv('  ').enabled).toEqual(APP_IDS);
  });

  it('reads a comma list, ignoring case and spaces', () => {
    expect(appsFromEnv(' Chat, Docs ,').enabled).toEqual(['chat', 'docs', 'drive', 'home', 'id']);
  });
});
