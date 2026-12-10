import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { parseApiEnv } from "./config/env";
import { DbModule } from "./db/db.module";
import { HealthModule } from "./health/health.module";
import { MusicbrainzModule } from "./musicbrainz/musicbrainz.module";

@Module({
  imports: [
    DbModule,
    // One Redis connection setting for every queue
    BullModule.forRootAsync({ useFactory: () => ({ connection: { url: parseApiEnv().REDIS_URL } }) }),
    HealthModule,
    MusicbrainzModule,
  ],
})
export class AppModule {}
