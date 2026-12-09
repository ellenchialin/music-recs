import type { INestApplication } from "@nestjs/common";

// Shared by main.ts and the tests, so tests hit the same paths production serves
export function configureApp<T extends INestApplication>(app: T): T {
  // Version in the path, not a header: visible in logs and curl, and easy to proxy
  app.setGlobalPrefix("v1");
  app.enableShutdownHooks();
  return app;
}
