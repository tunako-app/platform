import { Module } from '@nestjs/common';
import { HubController } from './hub.controller';
import { HubConsumers } from './hub.service';
import { HUB_CONFIG, loadHubConfig, Meili } from './meili';
import { Queries } from './queries.service';

@Module({
  controllers: [HubController],
  providers: [{ provide: HUB_CONFIG, useFactory: () => loadHubConfig() }, Meili, HubConsumers, Queries],
  exports: [HubConsumers, Queries, Meili],
})
export class HubModule {}
