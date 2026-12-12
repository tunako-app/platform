import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createRemoteJWKSet, type JWTPayload, jwtVerify } from 'jose';
import { TUNAKO_CONFIG, type TunakoConfig } from './config';
import { Revocations } from './revocations';
import { type AuthUser, IS_PUBLIC } from './user';

/**
 * Global guard (registered by TunakoModule as APP_GUARD). Verifies the bearer JWT against the ID
 * provider's JWKS (fetched from OIDC_JWKS_URL, internal) and checks `iss` (public issuer) and `aud`
 * (the one audience), then refuses a token that ID revoked since (disabled user, ended session: see
 * {@link Revocations}, answered from memory). Attaches `req.user`. Routes marked @Public() skip it.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;

  constructor(
    private readonly reflector: Reflector,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
    private readonly revocations: Revocations,
  ) {
    this.jwks = createRemoteJWKSet(new URL(cfg.oidcJwksUrl));
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | undefined>; user?: AuthUser }>();
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) throw new UnauthorizedException('missing bearer token');
    let payload: JWTPayload;
    try {
      payload = (
        await jwtVerify(token, this.jwks, { issuer: this.cfg.oidcIssuer, audience: this.cfg.oidcResource })
      ).payload;
      if (!payload.sub) throw new Error('token has no sub');
    } catch (err) {
      throw new UnauthorizedException(`invalid token: ${(err as Error).message}`);
    }
    const text = (claim: unknown) => (typeof claim === 'string' ? claim : undefined);
    const sid = text(payload.sid);
    if (this.revocations.isRevoked(payload.sub, sid, payload.iat)) {
      throw new UnauthorizedException('token revoked: the session ended, sign in again');
    }
    req.user = {
      id: payload.sub,
      name: text(payload.name) ?? payload.sub,
      org: text(payload.org) ?? this.cfg.org,
      ...(text(payload.role) && { role: text(payload.role) }),
      ...(sid && { sid }),
      ...(text(payload.kind) && { kind: text(payload.kind) }),
      ...(text(payload.step_up) && { step_up: text(payload.step_up) }),
    };
    return true;
  }
}
