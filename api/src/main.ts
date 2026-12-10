// Must load before any Nest code: decorators store their metadata through it
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { parseApiEnv } from "./config/env";
import { configureApp } from "./configure-app";
import { serveSwaggerUi } from "./openapi";
import { WarmQueue } from "./warm/warm-queue";

async function bootstrap() {
  const env = parseApiEnv();
  const app = configureApp(await NestFactory.create(AppModule));
  serveSwaggerUi(app);
  // On SIGTERM (a deploy), Nest runs the shutdown hooks: the queue finishes its lookup first
  app.enableShutdownHooks();
  await app.listen(env.PORT);
  // Here, not in a module: tests build AppModule too, and their apps must not start the loop
  app.get(WarmQueue).start();
}

await bootstrap();
