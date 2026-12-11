import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APP_IDS } from '@tunako/contracts/apps';
import { describe, expect, it } from 'vitest';
import { listLines, plan, readEnabled, run, writeEnabled } from './apps.mjs';
import { table, tableInReadme } from './readme-table.mjs';

describe('plan', () => {
  it('enabling devices adds what it requires and says so', () => {
    const result = plan('enable', ['id', 'chat'], 'devices');
    expect(result.others).toEqual(['vault']);
    expect(result.text).toBe('Enabling devices also enables: vault.');
    expect(result.enabled).toEqual(['chat', 'home', 'vault', 'id', 'devices']);
  });

  it('disabling drive disables what requires it, and only that', () => {
    const result = plan('disable', APP_IDS, 'drive');
    expect(result.others).toEqual(['mail', 'docs', 'expenses', 'sign']);
    expect(result.text).toBe('Disabling drive also disables: mail, docs, expenses, sign.');
    expect(result.enabled).toContain('chat');
  });

  it('disabling vault disables devices', () => {
    expect(plan('disable', APP_IDS, 'vault').text).toBe('Disabling vault also disables: devices.');
  });

  it('does nothing when the app is already in the wanted state', () => {
    expect(plan('enable', APP_IDS, 'chat').text).toBe('chat is already on.');
    expect(plan('disable', ['id'], 'chat').text).toBe('chat is already off.');
  });
});

describe('list', () => {
  it('prints every app with on/off, requires and uses', () => {
    const lines = listLines(['id', 'drive']);
    expect(lines).toHaveLength(APP_IDS.length);
    expect(lines.find((l) => /^on {3}drive /.test(l))).toMatch(/^on {3}drive +requires: - {2}uses: chat,/);
    expect(lines.find((l) => /^off {2}devices/.test(l))).toMatch(/^off {2}devices +requires: vault, id/);
  });
});

describe('env file', () => {
  it('keeps other lines and both keys equal', () => {
    const text = writeEnabled('FOO=1\nTUNAKO_APPS=chat\n', ['id', 'chat']);
    expect(text).toBe('FOO=1\nTUNAKO_APPS=id,chat\nCOMPOSE_PROFILES=id,chat\n');
    expect(readEnabled(text)).toEqual(['chat', 'home', 'id']);
  });

  it('reads no line, or a blank one, as only the always-on apps', () => {
    expect(readEnabled('')).toEqual(['home', 'id']);
    expect(readEnabled('TUNAKO_APPS=\n')).toEqual(['home', 'id']);
  });
});

describe('run', () => {
  const scratch = (content) => {
    const file = join(mkdtempSync(join(tmpdir(), 'apps-')), '.env');
    writeFileSync(file, content);
    return file;
  };
  const go = (argv, envFile, ask = async () => true) => {
    const lines = [];
    return run(argv, { envFile, ask, out: (l) => lines.push(l) }).then((code) => ({ code, lines }));
  };

  it('writes the cascade after a yes and leaves the file alone after a no', async () => {
    const file = scratch('TUNAKO_APPS=id,drive,mail\nCOMPOSE_PROFILES=id,drive,mail\n');
    const refused = await go(['disable', 'drive'], file, async () => false);
    expect(refused.code).toBe(1);
    expect(readFileSync(file, 'utf8')).toContain('id,drive,mail');
    const done = await go(['disable', 'drive', '--yes'], file);
    expect(done.code).toBe(0);
    expect(readFileSync(file, 'utf8')).toBe('TUNAKO_APPS=home,id\nCOMPOSE_PROFILES=home,id\n');
  });

  it('refuses id, home and unknown apps', async () => {
    const file = scratch('');
    expect((await go(['disable', 'id'], file)).code).toBe(1);
    expect((await go(['disable', 'home'], file)).code).toBe(1);
    expect((await go(['enable', 'nope'], file)).code).toBe(1);
  });
});

describe('README table', () => {
  it('is found between its markers', () => {
    expect(tableInReadme(`x\n<!-- apps-table:start -->\n${table()}\n<!-- apps-table:end -->\ny`)).toBe(
      table(),
    );
  });
});
