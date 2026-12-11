import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Logger, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { TUNAKO_CONFIG, type TunakoConfig } from './config';

/**
 * Standard `main.ts` body: `bootstrap(AppModule)`. Sets the `/api` prefix (except `/config.json`),
 * CORS for the other apps' public origins, a 2 MB JSON body limit, serves the built SPA with SPA
 * fallback (any GET that is not `/api/*`, `/config.json` or an existing file returns index.html), and
 * listens on HOST:PORT.
 */
export async function bootstrap(module: Type<unknown>): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(module);
  const cfg = app.get<TunakoConfig>(TUNAKO_CONFIG);
  const log = new Logger(`tunako-${cfg.app}`);

  app.setGlobalPrefix('api', { exclude: ['config.json'] });
  app.enableCors({
    origin: Object.values(cfg.appUrls).map((u) => new URL(u).origin),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
  });
  app.useBodyParser('json', { limit: '2mb' });

  const webDir = cfg.webDir;
  if (webDir && existsSync(join(webDir, 'index.html'))) {
    app.useStaticAssets(webDir, { index: false });
    app.use((req: Request, res: Response, next: NextFunction) => {
      const isSpaRoute = req.method === 'GET' && !req.path.startsWith('/api') && req.path !== '/config.json';
      if (isSpaRoute) res.sendFile(join(webDir, 'index.html'));
      else next();
    });
    log.log(`serving SPA from ${webDir}`);
  }

  app.enableShutdownHooks();
  await app.listen(cfg.port, cfg.host);
  log.log(`${cfg.app} listening on http://${cfg.host}:${cfg.port}`);
  return app;
}
