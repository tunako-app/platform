import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { TUNAKO_CONFIG, type TunakoConfig } from './config';
import { type AuthUser, IS_PUBLIC } from './user';

/**
 * Global guard (registered by TunakoModule as APP_GUARD). Verifies the bearer JWT against the ID
 * provider's JWKS (fetched from OIDC_JWKS_URL, internal) and checks `iss` (public issuer) and `aud`
 * (the one POC audience). Attaches `req.user`. Routes marked @Public() skip it.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;

  constructor(
    private readonly reflector: Reflector,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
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
    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: this.cfg.oidcIssuer,
        audience: this.cfg.oidcResource,
      });
      if (!payload.sub) throw new Error('token has no sub');
      req.user = {
        id: payload.sub,
        name: typeof payload.name === 'string' ? payload.name : payload.sub,
        org: typeof payload.org === 'string' ? payload.org : this.cfg.org,
      };
      return true;
    } catch (err) {
      throw new UnauthorizedException(`invalid token: ${(err as Error).message}`);
    }
  }
}
