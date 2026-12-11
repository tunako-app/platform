import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { TunakoModule } from '@tunako-poc/server';
import { ChatCards } from './cards';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

@Module({
  imports: [
    // Gives the service auth, db + migrations, outbox/events, OpenFGA, /api/health, /config.json, the
    // card endpoint (GET /api/refs/describe) and the SPA.
    TunakoModule.forRoot({
      app: 'chat',
      migrationsDir: join(__dirname, '..', 'migrations'),
      cards: ChatCards,
    }),
  ],
  controllers: [ChatController],
  providers: [ChatService],
})
export class AppModule {}
