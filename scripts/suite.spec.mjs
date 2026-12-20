import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  APPS,
  addressOf,
  asRegex,
  buildEnv,
  expiry,
  PUBLIC,
  parentDomain,
  parseEnv,
  TUNNEL_TARGETS,
  tunnelRoutes,
  tunnelTokenProblem,
} from './suite.mjs';
import { tunnelPublished } from './suite-check.mjs';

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

describe('HTTPS and the shared services', () => {
  const https = { TUNAKO_URL_PATTERN: 'https://<app>.example.com' };

  it('behind HTTPS the apps keep only their service name, the public name leads to the proxy', () => {
    const env = buildEnv({}, https);
    expect(env.ID_ALIAS).toBe('id');
    expect(env.COLLABORA_ALIAS).toBe('collabora');
    expect(buildEnv({}).ID_ALIAS).toBeUndefined();
  });

  it('Caddy brings its own root: its profile, the volume it copies it to, the file Node and Collabora read', () => {
    const env = buildEnv({}, { ...https, TUNAKO_PROXY: 'caddy' });
    expect(env.COMPOSE_PROFILES.split(',')).toContain('caddy');
    expect(env.TUNAKO_CA_DIR).toBe('tunako-ca');
    expect(env.TUNAKO_NODE_CA).toBe('/tunako-ca/root.crt');
    expect(env.COLLABORA_TERMINATION).toBe('true');
    expect(env.COLLABORA_EXTRA).toContain('--o:server_name=collabora.example.com');
    expect(env.COLLABORA_EXTRA).toContain('--o:ssl.ca_file_path=/tunako-ca/root.crt');
  });

  it("the administrator's own root is mounted from its directory", () => {
    const env = buildEnv({}, { ...https, TUNAKO_CA_FILE: '/etc/tunako/ca/my-root.pem' });
    expect(env.TUNAKO_CA_DIR).toBe('/etc/tunako/ca');
    expect(env.TUNAKO_NODE_CA).toBe('/tunako-ca/my-root.pem');
    expect(env.COMPOSE_PROFILES.split(',')).not.toContain('caddy');
  });

  it('a public certificate needs no root at all', () => {
    const env = buildEnv({}, https);
    expect(env.TUNAKO_NODE_CA).toBeUndefined();
    expect(env.COLLABORA_EXTRA).not.toContain('ca_file_path');
  });

  it('refuses what cannot work', () => {
    expect(() => buildEnv({}, { TUNAKO_PROXY: 'caddy' })).toThrow('https pattern');
    expect(() =>
      buildEnv({}, { TUNAKO_URL_PATTERN: 'https://<app>.example.com:<port>', TUNAKO_PROXY: 'caddy' }),
    ).toThrow('no port');
    expect(() => buildEnv({}, { ...https, TUNAKO_PROXY: 'caddy', TUNAKO_CA_FILE: '/x.pem' })).toThrow(
      'own proxy',
    );
    expect(() => buildEnv({}, { TUNAKO_PROXY: 'nginx' })).toThrow('none, caddy or cloudflare');
  });

  it('every shared service has a generated secret, and OpenFGA reaches PostgreSQL with its password', () => {
    const env = buildEnv({});
    for (const key of ['POSTGRES_PASSWORD', 'NATS_TOKEN', 'OPENFGA_API_KEY', 'MEILI_MASTER_KEY'])
      expect(env[key]).toMatch(/^[0-9a-f]{48}$/);
    expect(env.OPENFGA_DATASTORE_URI).toContain(`postgres:${env.POSTGRES_PASSWORD}@postgres`);
    expect(env.TUNAKO_BIND).toBe('127.0.0.1');
  });
});

describe('expiry', () => {
  it('reads the exp of a token and is 0 for anything else', () => {
    expect(expiry(jwt({ exp: 1234 }))).toBe(1234);
    expect(expiry('')).toBe(0);
    expect(expiry('not a token')).toBe(0);
  });
});

describe('Cloudflare Tunnel mode', () => {
  const cf = { TUNAKO_URL_PATTERN: 'https://<app>.chevrier.dev', TUNAKO_PROXY: 'cloudflare' };

  it('turns on the cloudflare profile, keeps the apps without their public alias, needs no root certificate', () => {
    const env = buildEnv({}, cf);
    expect(env.COMPOSE_PROFILES.split(',')).toContain('cloudflare');
    expect(env.COMPOSE_PROFILES.split(',')).not.toContain('caddy');
    expect(env.ID_ALIAS).toBe('id');
    expect(env.APP_URL_DRIVE).toBe('https://drive.chevrier.dev');
    expect(env.WEBAUTHN_RP_ID).toBe('chevrier.dev');
    expect(env.TUNAKO_NODE_CA).toBeUndefined();
    expect(env.COLLABORA_EXTRA).not.toContain('ca_file_path');
  });

  it('needs an https pattern with no port and has no use for a private CA', () => {
    expect(() => buildEnv({}, { TUNAKO_PROXY: 'cloudflare' })).toThrow('https pattern');
    expect(() => buildEnv({}, { ...cf, TUNAKO_CA_FILE: '/x.pem' })).toThrow('public certificate');
  });

  it('refuses to start without the token, says where to put it, and never prints one', () => {
    const message = tunnelTokenProblem(buildEnv({}, cf), 'stack/suite.env');
    expect(message).toContain('Nothing was started');
    expect(message).toContain('TUNNEL_TOKEN=<the token of the tunnel>');
    expect(message).toContain('stack/suite.env');
    expect(tunnelTokenProblem(buildEnv({ TUNNEL_TOKEN: 'secret-value' }, cf), 'f')).toBeNull();
    expect(
      tunnelTokenProblem(buildEnv({}, { TUNAKO_URL_PATTERN: 'https://<app>.example.com' }), 'f'),
    ).toBeNull();
  });

  it('keeps the token written by hand when the file is rewritten, and never invents one', () => {
    expect(buildEnv({ TUNNEL_TOKEN: 'secret-value' }, cf).TUNNEL_TOKEN).toBe('secret-value');
    expect(buildEnv({}, cf).TUNNEL_TOKEN).toBeUndefined();
  });

  it('routes the 15 names to the service and the container port, Collabora on 9980', () => {
    const routes = tunnelRoutes(buildEnv({}, cf));
    expect(routes).toHaveLength(15);
    expect(routes[0]).toEqual({ host: 'id.chevrier.dev', service: 'http://id:5100' });
    expect(routes.find((r) => r.host === 'livekit.chevrier.dev').service).toBe('http://livekit:5134');
    expect(routes.find((r) => r.host === 'collabora.chevrier.dev').service).toBe('http://collabora:9980');
    expect(routes.find((r) => r.host === 'hub.chevrier.dev').service).toBe('http://hub:5104');
  });

  it('every target is a service of compose.yaml listening on that port', () => {
    const compose = readFileSync(new URL('../stack/compose.yaml', import.meta.url), 'utf8');
    const block = (name) => compose.split(new RegExp(`^  ${name}:$`, 'm'))[1]?.split(/^ {2}\S/m)[0] ?? '';
    for (const [name, { service, port }] of Object.entries(TUNNEL_TARGETS)) {
      expect(service).toBe(name);
      expect(block(name), name).toMatch(
        name === 'collabora'
          ? /:9980"/
          : name === 'livekit'
            ? new RegExp(`port: ${port}`)
            : new RegExp(`PORT: "${port}"`),
      );
    }
  });

  it('no service publishes a port: compose.tunnel.yaml resets every list compose.yaml has', () => {
    const base = readFileSync(new URL('../stack/compose.yaml', import.meta.url), 'utf8');
    const tunnel = readFileSync(new URL('../stack/compose.tunnel.yaml', import.meta.url), 'utf8');
    const publishing = [];
    let service = '';
    for (const line of base.split('\n')) {
      const name = line.match(/^ {2}([a-z-]+):$/)?.[1];
      if (name) service = name;
      else if (/^ {4}ports:/.test(line) && service) publishing.push(service);
    }
    expect(publishing.length).toBeGreaterThan(15);
    for (const service of publishing) expect(tunnel, service).toContain(`  ${service}: { ports: !reset [] }`);
  });

  it('suite:check: published ports are the failure, LiveKit media is allowed with a public IP', () => {
    const containers = [
      {
        Service: 'id',
        Publishers: [{ URL: '127.0.0.1', PublishedPort: 5100, TargetPort: 5100, Protocol: 'tcp' }],
      },
      {
        Service: 'livekit',
        Publishers: [{ URL: '0.0.0.0', PublishedPort: 5136, TargetPort: 5136, Protocol: 'udp' }],
      },
      { Service: 'cloudflared', Publishers: [] },
    ];
    expect(tunnelPublished(containers, { TUNAKO_PROXY: 'none' })).toEqual([]);
    expect(tunnelPublished(containers, { TUNAKO_PROXY: 'cloudflare' })).toHaveLength(2);
    expect(
      tunnelPublished(containers, { TUNAKO_PROXY: 'cloudflare', TUNAKO_PUBLIC_IP: '203.0.113.7' }),
    ).toHaveLength(1);
    expect(tunnelPublished([containers[2]], { TUNAKO_PROXY: 'cloudflare' })).toEqual([]);
  });
});
