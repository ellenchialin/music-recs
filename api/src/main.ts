// Must load before any Nest code: decorators store their metadata through it
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { parseApiEnv } from "./config/env";
import { configureApp } from "./configure-app";
import { serveSwaggerUi } from "./openapi";

async function bootstrap() {
  const env = parseApiEnv();
  const app = configureApp(await NestFactory.create(AppModule));
  serveSwaggerUi(app);
  await app.listen(env.PORT);
}

await bootstrap();
