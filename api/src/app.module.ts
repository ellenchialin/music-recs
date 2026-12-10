import { Module } from "@nestjs/common";
import { DbModule } from "./db/db.module";
import { HealthModule } from "./health/health.module";
import { WarmModule } from "./warm/warm.module";

@Module({
  imports: [DbModule, HealthModule, WarmModule],
})
export class AppModule {}
