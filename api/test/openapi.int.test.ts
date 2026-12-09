import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { buildOpenApiDocument } from "../src/openapi";

describe("OpenAPI document", () => {
  async function document() {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = configureApp(moduleRef.createNestApplication());
    await app.init();
    try {
      return buildOpenApiDocument(app);
    } finally {
      await app.close();
    }
  }

  it("lists the health route under its /v1 path, with its response shapes", async () => {
    const doc = await document();
    const health = doc.paths["/v1/health"]?.get;

    expect(health?.responses).toHaveProperty("200");
    expect(health?.responses).toHaveProperty("503");
  });

  // A file snapshot: CI fails when a route changes but api/openapi.json wasn't regenerated.
  // Regenerate with `pnpm --filter @music-recs/api openapi`
  it("matches the committed api/openapi.json", async () => {
    await expect(`${JSON.stringify(await document(), null, 2)}\n`).toMatchFileSnapshot("../openapi.json");
  });
});
