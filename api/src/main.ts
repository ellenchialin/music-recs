// Must load before any Nest code: decorators store their metadata through it
import "reflect-metadata";
import { getQueueToken } from "@nestjs/bullmq";
import { NestFactory } from "@nestjs/core";
import type { Queue } from "bullmq";
import { AppModule } from "./app.module";
import { parseApiEnv } from "./config/env";
import { configureApp } from "./configure-app";
import { MAINTENANCE_QUEUE, scheduleMaintenance } from "./maintenance/maintenance.module";
import { serveSwaggerUi } from "./openapi";

async function bootstrap() {
  const env = parseApiEnv();
  const app = configureApp(await NestFactory.create(AppModule));
  serveSwaggerUi(app);
  // Here, not in a module: tests build AppModule too, and their apps must not start timed jobs
  await scheduleMaintenance(app.get<Queue>(getQueueToken(MAINTENANCE_QUEUE)));
  await app.listen(env.PORT);
}

await bootstrap();
