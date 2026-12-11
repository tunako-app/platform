import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { TunakoModule } from '@tunako-poc/server';

@Module({
  imports: [
    // Gives the service auth, db + migrations, outbox/events, OpenFGA, /api/health, /config.json and
    // the SPA. Add `cards: <CardProvider class>` to expose GET /api/refs/describe.
    TunakoModule.forRoot({ app: 'tasks', migrationsDir: join(__dirname, '..', 'migrations') }),
  ],
})
export class AppModule {}
