import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthGuard } from './auth.guard';
import { loadConfig } from './config';
import type { Revocations } from './revocations';
import { IS_PUBLIC } from './user';

const ISS = 'http://localhost:5100';
const AUD = 'urn:tunako:api';

describe('AuthGuard', () => {
  let server: Server;
  let guard: AuthGuard;
  let sign: (claims: Record<string, unknown>, opts?: { iss?: string; aud?: string }) => Promise<string>;

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
    server = createServer((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ keys: [jwk] }));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    guard = new AuthGuard(
      new Reflector(),
      loadConfig({
        app: 'chat',
        migrationsDir: '/x',
        overrides: { oidcIssuer: ISS, oidcResource: AUD, oidcJwksUrl: `http://127.0.0.1:${port}/jwks` },
      }),
      { isRevoked: () => false } as unknown as Revocations, // the real one is tested in test/revocation.spec.ts
    );
    sign = (claims, opts = {}) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuer(opts.iss ?? ISS)
        .setAudience(opts.aud ?? AUD)
        .setSubject('alice')
        .setExpirationTime('5m')
        .sign(privateKey);
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const ctx = (authorization?: string, isPublic = false) => {
    const req: { headers: Record<string, string | undefined>; user?: unknown } = {
      headers: { authorization },
    };
    const handler = () => undefined;
    if (isPublic) Reflect.defineMetadata(IS_PUBLIC, true, handler);
    const context = {
      getHandler: () => handler,
      getClass: () => class {},
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    return { context, req };
  };

  it('accepts a valid token and attaches the user', async () => {
    const { context, req } = ctx(`Bearer ${await sign({ name: 'Alice Martin', org: 'acme' })}`);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.user).toEqual({ id: 'alice', name: 'Alice Martin', org: 'acme' });
  });

  it('rejects a missing token, a wrong issuer and a wrong audience', async () => {
    await expect(guard.canActivate(ctx().context)).rejects.toThrow(UnauthorizedException);
    const badIss = await sign({}, { iss: 'http://evil.example' });
    await expect(guard.canActivate(ctx(`Bearer ${badIss}`).context)).rejects.toThrow(UnauthorizedException);
    const badAud = await sign({}, { aud: 'urn:other' });
    await expect(guard.canActivate(ctx(`Bearer ${badAud}`).context)).rejects.toThrow(UnauthorizedException);
    await expect(guard.canActivate(ctx('Bearer garbage').context)).rejects.toThrow(UnauthorizedException);
  });

  it('lets @Public() routes through without a token', async () => {
    await expect(guard.canActivate(ctx(undefined, true).context)).resolves.toBe(true);
  });
});
