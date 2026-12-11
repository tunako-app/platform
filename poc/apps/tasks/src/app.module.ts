import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { TunakoModule } from '@tunako-poc/server';
import { TaskCards } from './task-cards';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';

@Module({
  imports: [
    // Auth, db + migrations, outbox/events, OpenFGA, /api/health, /config.json, the SPA and the card
    // endpoint (`TaskCards`, instantiated inside the kit module: it injects only kit providers).
    TunakoModule.forRoot({
      app: 'tasks',
      migrationsDir: join(__dirname, '..', 'migrations'),
      cards: TaskCards,
    }),
  ],
  controllers: [TasksController],
  providers: [TasksService],
})
export class AppModule {}
