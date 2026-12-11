import { Controller, Get, Inject } from '@nestjs/common';
import type { PublicConfig } from '@tunako/contracts';
import { TUNAKO_CONFIG, type TunakoConfig } from './config';
import { Public } from './user';

@Controller()
export class HealthController {
  constructor(@Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig) {}

  /** GET /api/health (public). */
  @Public()
  @Get('health')
  health() {
    return { status: 'ok', app: this.cfg.app };
  }

  /**
   * GET /config.json (public, NOT under /api): what a built SPA needs to run anywhere. `clientId` is
   * `<app>-web`, `resource` the one audience, `apps` the browser-facing URL of every app and `enabled`
   * the apps that run in this organization. Typed as `PublicConfig`.
   */
  @Public()
  @Get('config.json')
  config(): PublicConfig {
    return {
      app: this.cfg.app,
      org: this.cfg.org,
      issuer: this.cfg.oidcIssuer,
      clientId: `${this.cfg.app}-web`,
      resource: this.cfg.oidcResource,
      apps: this.cfg.appUrls,
      enabled: this.cfg.enabledApps,
    };
  }
}
