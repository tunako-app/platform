import { describe, expect, it } from 'vitest';
import { APPS, addressOf, asRegex, buildEnv, expiry, PUBLIC, parentDomain, parseEnv } from './suite.mjs';

const jwt = (payload) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`;

describe('addresses', () => {
  it('the default pattern is one name per app on the loopback, with the app port', () => {
    expect(addressOf('http://<app>.tunako.localhost:<port>', 'drive', 5103)).toBe(
      'http://drive.tunako.localhost:5103',
    );
  });

  it('a pattern with no port gives the address behind a TLS proxy', () => {
    expect(addressOf('https://<app>.example.com', 'drive', 5103)).toBe('https://drive.example.com');
  });

  it('the relying party is the pattern without its app label', () => {
    expect(parentDomain('http://<app>.tunako.localhost:<port>')).toBe('tunako.localhost');
    expect(parentDomain('https://<app>.example.com')).toBe('example.com');
  });

  it('escapes the dots of an address for a regular expression', () => {
    expect(asRegex('http://docs.tunako.localhost:5108')).toBe('http://docs\\.tunako\\.localhost:5108');
  });
});

describe('suite.env', () => {
  it('makes every secret once and keeps it on the next run', () => {
    const first = buildEnv({});
    expect(first.SEALER_TOKEN).toMatch(/^[0-9a-f]{36}$/);
    expect(first.S3_ACCESS_KEY).not.toBe(first.S3_SECRET_KEY);
    const second = buildEnv(
      parseEnv(
        Object.entries(first)
          .map(([k, v]) => `${k}=${v}`)
          .join('\n'),
      ),
    );
    expect(second).toEqual(first);
  });

  it('keeps a token and the settings already in the file, and a caller can change a setting', () => {
    const env = buildEnv({ CRM_SERVICE_TOKEN: 'kept', TUNAKO_ORG: 'old' }, { TUNAKO_ORG: 'new' });
    expect(env.CRM_SERVICE_TOKEN).toBe('kept');
    expect(env.TUNAKO_ORG).toBe('new');
    expect(env.TUNAKO_MAIL_DOMAIN).toBe('new.test');
  });

  it('gives every app and both engines an address and a host name', () => {
    const env = buildEnv({});
    for (const name of Object.keys(PUBLIC)) {
      expect(env[`APP_URL_${name.toUpperCase()}`]).toMatch(/^(http|ws):\/\//);
      expect(env[`${name.toUpperCase()}_HOST`]).toBe(`${name}.tunako.localhost`);
    }
    expect(env.LIVEKIT_URL).toBe('ws://livekit.tunako.localhost:5134');
    expect(env.COMPOSE_PROFILES.split(',')).toEqual(['suite', ...Object.keys(APPS)]);
    expect(env.WEBAUTHN_ORIGINS.split(',')).toHaveLength(12);
  });

  it('follows the pattern the administrator sets', () => {
    const env = buildEnv({}, { TUNAKO_URL_PATTERN: 'https://<app>.example.com' });
    expect(env.APP_URL_ID).toBe('https://id.example.com');
    expect(env.ID_HOST).toBe('id.example.com');
    expect(env.APP_URL_LIVEKIT).toBe('wss://livekit.example.com');
    expect(env.WEBAUTHN_RP_ID).toBe('example.com');
  });
});

describe('expiry', () => {
  it('reads the exp of a token and is 0 for anything else', () => {
    expect(expiry(jwt({ exp: 1234 }))).toBe(1234);
    expect(expiry('')).toBe(0);
    expect(expiry('not a token')).toBe(0);
  });
});
