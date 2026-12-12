import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';

/** The authenticated user, from the verified access token. */
export interface AuthUser {
  /** `sub` claim: the user id (`alice`). */
  id: string;
  name: string;
  org: string;
  /** Claims below are set only when the token carries them. */
  /** `role` claim (`admin`, ...). */
  role?: string;
  /** `sid` claim: the ID session the token belongs to. */
  sid?: string;
  /** `kind` claim: what sort of token ID issued. */
  kind?: string;
  /** `step_up` claim: the purpose a step-up token was issued for. Services refuse it unless they expect it. */
  step_up?: string;
}

export const IS_PUBLIC = 'tunako:isPublic';
/** Opts a controller or handler out of the global AuthGuard. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Injects the {@link AuthUser} the guard attached to the request. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<{ user: AuthUser }>();
  return req.user;
});
