import { Inject, Injectable } from '@nestjs/common';
import { type AppId, isAppId } from '@tunako/contracts';
import { TUNAKO_CONFIG, type TunakoConfig } from './config';

/**
 * Which apps run in this organization, from `TUNAKO_APPS` (see `appsFromEnv` in @tunako/contracts).
 * Inject it wherever a feature depends on another app: `if (apps.isEnabled('drive')) ...`.
 */
@Injectable()
export class Apps {
  constructor(@Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig) {}

  /** The enabled apps, in manifest order. */
  get enabled(): readonly AppId[] {
    return this.cfg.enabledApps;
  }

  /**
   * Is this app running? The hub is always on and anything that is not an app of the manifest (a typo, a
   * URN of a foreign system) is not enabled, so a caller can pass the `app` of any URN.
   */
  isEnabled(app: string): boolean {
    return app === 'hub' || (isAppId(app) && this.cfg.enabledApps.includes(app));
  }
}
