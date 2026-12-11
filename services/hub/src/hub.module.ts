import { Module } from '@nestjs/common';
import { HubConsumers } from './consumers';
import { HubController } from './hub.controller';
import { LiveBus } from './live';
import { HUB_CONFIG, loadHubConfig, Meili } from './meili';
import { Queries } from './queries';

@Module({
  controllers: [HubController],
  providers: [
    { provide: HUB_CONFIG, useFactory: () => loadHubConfig() },
    Meili,
    LiveBus,
    HubConsumers,
    Queries,
  ],
  exports: [HubConsumers, Queries, Meili, LiveBus],
})
export class HubModule {}
