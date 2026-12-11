import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';

/** The authenticated user, from the verified access token. */
export interface AuthUser {
  /** `sub` claim: the user id (`alice`). */
  id: string;
  name: string;
  org: string;
}

export const IS_PUBLIC = 'tunako:isPublic';
/** Opts a controller or handler out of the global AuthGuard. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Injects the {@link AuthUser} the guard attached to the request. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<{ user: AuthUser }>();
  return req.user;
});
