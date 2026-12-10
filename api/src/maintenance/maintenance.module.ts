import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { MusicbrainzModule } from "../musicbrainz/musicbrainz.module";
import { MAINTENANCE_QUEUE, MaintenanceProcessor } from "./maintenance.queue";

export { MAINTENANCE_QUEUE, MaintenanceProcessor, REFRESH_BATCH, scheduleMaintenance } from "./maintenance.queue";

@Module({
  imports: [BullModule.registerQueue({ name: MAINTENANCE_QUEUE }), MusicbrainzModule],
  providers: [MaintenanceProcessor],
})
export class MaintenanceModule {}
