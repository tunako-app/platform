import { type DynamicModule, Global, Module, type Type } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { AppName } from '@tunako/contracts';
import { Apps } from './apps';
import { AuthGuard } from './auth.guard';
import { CARD_PROVIDER, type CardProvider, RefsController } from './cards';
import { type ConfigOptions, loadConfig, TUNAKO_CONFIG, type TunakoConfig } from './config';
import { Events } from './consumer';
import { HealthController } from './controllers';
import { Db } from './db';
import { Fga } from './fga';
import { Nats } from './nats';
import { Outbox } from './outbox';
import { Revocations } from './revocations';

export interface TunakoModuleOptions {
  app: AppName;
  /** Absolute path of the app's `migrations/*.sql`. */
  migrationsDir: string;
  /**
   * Class implementing {@link CardProvider}; mounts `GET /api/refs/describe`. It is instantiated INSIDE
   * the kit module, so its constructor may only inject kit providers (Db, Fga, Outbox, Events, Nats,
   * TUNAKO_CONFIG), not the app's own services.
   */
  cards?: Type<CardProvider>;
  /** Built SPA directory. Default: `<migrationsDir>/../web/dist`. */
  webDir?: string;
  /** Override any resolved config value (tests). */
  config?: ConfigOptions['overrides'];
}

/**
 * `TunakoModule.forRoot({ app, migrationsDir, cards? })`: global module giving a service the
 * AuthGuard (APP_GUARD), `Apps`, `Db`, `Nats`, `Outbox` (+ relay), `Events`, `Fga`, `Revocations`, GET /api/health and
 * GET /config.json, and the card endpoint when `cards` is given.
 */
@Global()
@Module({})
// biome-ignore lint/complexity/noStaticOnlyClass: Nest's dynamic-module convention (`forRoot`)
export class TunakoModule {
  static forRoot(opts: TunakoModuleOptions): DynamicModule {
    const config: TunakoConfig = loadConfig({
      app: opts.app,
      migrationsDir: opts.migrationsDir,
      webDir: opts.webDir,
      overrides: opts.config,
    });
    const providers = [
      { provide: TUNAKO_CONFIG, useValue: config },
      { provide: APP_GUARD, useClass: AuthGuard },
      Apps,
      Db,
      Nats,
      Outbox,
      Events,
      Fga,
      Revocations,
      ...(opts.cards ? [{ provide: CARD_PROVIDER, useClass: opts.cards }] : []),
    ];
    return {
      module: TunakoModule,
      global: true,
      controllers: [HealthController, ...(opts.cards ? [RefsController] : [])],
      providers,
      exports: [TUNAKO_CONFIG, Apps, Db, Nats, Outbox, Events, Fga, Revocations],
    };
  }
}
