import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { TunakoModule } from '@tunako-poc/server';
import { DriveCards } from './cards';
import { Directory } from './directory';
import { FilesController } from './files.controller';

@Module({
  imports: [
    TunakoModule.forRoot({
      app: 'drive',
      migrationsDir: join(__dirname, '..', 'migrations'),
      cards: DriveCards,
    }),
  ],
  controllers: [FilesController],
  providers: [Directory],
})
export class AppModule {}
