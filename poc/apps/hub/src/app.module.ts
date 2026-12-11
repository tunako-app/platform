import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { TunakoModule } from '@tunako-poc/server';
import { HubModule } from './hub.module';

@Module({
  imports: [
    TunakoModule.forRoot({ app: 'hub', migrationsDir: join(__dirname, '..', 'migrations') }),
    HubModule,
  ],
})
export class AppModule {}
