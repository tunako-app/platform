import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Apps } from '../src/apps';
import { AuthGuard } from '../src/auth.guard';
import type { TunakoConfig } from '../src/config';
import { Events } from '../src/consumer';
import { Revocations } from '../src/revocations';
import type { AuthUser } from '../src/user';
import { type Harness, harness, waitFor } from './helpers';

const urn = (id: string) => `urn:tunako:acme:id:user:${id}`;
const now = () => Math.floor(Date.now() / 1000);

describe('revoked tokens are refused at once (real Postgres + NATS)', () => {
  let h: Harness;
  let jwks: Server;
  let cfg: TunakoConfig;
  let sign: (sub: string, iat: number, claims?: Record<string, unknown>) => Promise<string>;
  let revocations: Revocations;
  let guard: AuthGuard;

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
    jwks = createServer((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ keys: [jwk] }));
    });
    await new Promise<void>((r) => jwks.listen(0, '127.0.0.1', r));
    h = await harness({ oidcJwksUrl: `http://127.0.0.1:${(jwks.address() as AddressInfo).port}/jwks` });
    cfg = h.cfg;
    sign = (sub, iat, claims = {}) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuer(cfg.oidcIssuer)
        .setAudience(cfg.oidcResource)
        .setSubject(sub)
        .setIssuedAt(iat)
        .setExpirationTime(now() + 3600)
        .sign(privateKey);
    revocations = new Revocations(h.db, h.events, h.nats, cfg);
    await revocations.onModuleInit();
    guard = new AuthGuard(new Reflector(), cfg, revocations);
  });
  afterAll(async () => {
    revocations?.onModuleDestroy();
    await h.teardown();
    await new Promise((r) => jwks.close(r));
  });

  const call = async (g: AuthGuard, token: string) => {
    const req: { headers: Record<string, string>; user?: AuthUser } = {
      headers: { authorization: `Bearer ${token}` },
    };
    const handler = () => undefined;
    const context = {
      getHandler: () => handler,
      getClass: () => class {},
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    await g.canActivate(context);
    return req.user;
  };
  const refused = (g: AuthGuard, token: string) => expect(call(g, token)).rejects.toThrow(/token revoked/);

  const publish = async (...inserts: Array<(c: never) => Promise<unknown>>) => {
    for (const add of inserts) await h.db.tx((c) => add(c as never));
    await h.outbox.relayOnce();
  };
  const disabled = (id: string) => (c: never) =>
    h.outbox.add(c, 'app.tunako.id.user.disabled', urn(id), {
      userUrn: urn(id),
      userId: id,
      reason: 'departed',
      refs: [],
    });
  const enabled = (id: string) => (c: never) =>
    h.outbox.add(c, 'app.tunako.id.user.enabled', urn(id), { userUrn: urn(id), userId: id, refs: [] });
  const sessionRevoked = (id: string, sid: string | null) => (c: never) =>
    h.outbox.add(c, 'app.tunako.id.session.revoked', urn(id), {
      userUrn: urn(id),
      userId: id,
      sid,
      revokedAt: new Date().toISOString(),
      refs: [],
    });

  it('refuses a token issued before user.disabled right after the event, not another user', async () => {
    const old = await sign('alice', now() - 60);
    await expect(call(guard, old)).resolves.toMatchObject({ id: 'alice' });
    await publish(disabled('alice'));
    await waitFor(() =>
      call(guard, old).then(
        () => false,
        () => true,
      ),
    );
    await refused(guard, old);
    await expect(call(guard, await sign('bob', now() - 60))).resolves.toMatchObject({ id: 'bob' });
  });

  it('refuses a user.compromised the same way', async () => {
    await publish((c: never) =>
      h.outbox.add(c, 'app.tunako.id.user.compromised', urn('dave'), {
        userUrn: urn('dave'),
        userId: 'dave',
        declaredBy: 'root',
        refs: [],
      }),
    );
    const old = await sign('dave', now() - 60);
    await waitFor(() =>
      call(guard, old).then(
        () => false,
        () => true,
      ),
    );
    await refused(guard, old);
  });

  it('is refused by a service that started after the event, from the stream alone', async () => {
    await h.db.query('DELETE FROM revocations'); // nothing to read back: only the stream remembers
    const late = { ...cfg, app: 'tasks' as const };
    const lateRevocations = new Revocations(
      h.db,
      new Events(h.db, h.nats, new Apps(late), late),
      h.nats,
      late,
    );
    await lateRevocations.onModuleInit();
    try {
      const lateGuard = new AuthGuard(new Reflector(), late, lateRevocations);
      await refused(lateGuard, await sign('alice', now() - 60)); // no waiting: boot caught up
      await expect(call(lateGuard, await sign('bob', now() - 60))).resolves.toMatchObject({ id: 'bob' });
    } finally {
      lateRevocations.onModuleDestroy();
    }
  });

  it('accepts a token issued after user.enabled and still refuses the older ones', async () => {
    await publish(enabled('alice'));
    await waitFor(async () => {
      const { jsm } = await h.nats.ready();
      return (await jsm.consumers.info(cfg.natsStream, 'chat-revocations')).num_pending === 0;
    });
    await expect(call(guard, await sign('alice', now() + 10))).resolves.toMatchObject({ id: 'alice' });
    await refused(guard, await sign('alice', now() - 60));
  });

  it('refuses a revoked sid while another session of the same user still works', async () => {
    await publish(sessionRevoked('carol', 's1'));
    const dead = await sign('carol', now() - 60, { sid: 's1' });
    await waitFor(() =>
      call(guard, dead).then(
        () => false,
        () => true,
      ),
    );
    await refused(guard, dead);
    await expect(call(guard, await sign('carol', now() - 60, { sid: 's2' }))).resolves.toMatchObject({
      id: 'carol',
    });
    await expect(call(guard, await sign('carol', now() - 60))).resolves.toMatchObject({ id: 'carol' });
    await expect(call(guard, await sign('carol', now() + 10, { sid: 's1' }))).resolves.toMatchObject({
      id: 'carol',
    });
  });

  it('a sid of null revokes every session of the user', async () => {
    await publish(sessionRevoked('erin', null));
    const dead = await sign('erin', now() - 60, { sid: 's9' });
    await waitFor(() =>
      call(guard, dead).then(
        () => false,
        () => true,
      ),
    );
    await refused(guard, dead);
  });

  it('a replica that did not handle the event learns it from the table', async () => {
    await h.db.query(`INSERT INTO revocations (user_id, sid, revoked_at) VALUES ('frank', NULL, now())`);
    const other = new Revocations(h.db, h.events, h.nats, { ...cfg, app: 'tasks', revocationRefreshMs: 100 });
    await other.onModuleInit();
    try {
      expect(other.isRevoked('frank', undefined, now() - 60)).toBe(true);
      await h.db.query(`INSERT INTO revocations (user_id, sid, revoked_at) VALUES ('gina', NULL, now())`);
      await waitFor(() => other.isRevoked('gina', undefined, now() - 60));
    } finally {
      other.onModuleDestroy();
    }
  });

  it('purges revocations older than the maximum token lifetime', async () => {
    await h.db.query(
      `INSERT INTO revocations (user_id, sid, revoked_at) VALUES ('old', NULL, now() - interval '2 days')`,
    );
    await publish(sessionRevoked('hank', 's1')); // any handled event purges
    await waitFor(
      async () => (await h.db.query(`SELECT 1 FROM revocations WHERE user_id = 'old'`)).rowCount === 0,
    );
  });

  it('does not touch the database to check a token', async () => {
    const token = await sign('bob', now() - 60);
    const pool = vi.spyOn(h.db.pool, 'query');
    const connect = vi.spyOn(h.db.pool, 'connect');
    for (let i = 0; i < 50; i++) await call(guard, token);
    expect(pool).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it('puts role, sid, kind and step_up on req.user when the token has them', async () => {
    const user = await call(
      guard,
      await sign('bob', now() - 60, {
        name: 'Bob',
        role: 'admin',
        sid: 's7',
        kind: 'user',
        step_up: 'vault',
      }),
    );
    expect(user).toEqual({
      id: 'bob',
      name: 'Bob',
      org: cfg.org,
      role: 'admin',
      sid: 's7',
      kind: 'user',
      step_up: 'vault',
    });
    expect(await call(guard, await sign('bob', now() - 60))).toEqual({
      id: 'bob',
      name: 'bob',
      org: cfg.org,
    });
  });

  it('rejects an invalid token with its own message, not the revoked one', async () => {
    await expect(call(guard, 'garbage')).rejects.toThrow(UnauthorizedException);
    await expect(call(guard, 'garbage')).rejects.toThrow(/invalid token/);
  });
});
