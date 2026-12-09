import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { DB } from "../src/db/db.module";

describe("GET /v1/health", () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
  });

  async function start(overrideDb?: unknown) {
    let builder = Test.createTestingModule({ imports: [AppModule] });
    if (overrideDb) builder = builder.overrideProvider(DB).useValue(overrideDb);
    const moduleRef = await builder.compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    return app;
  }

  it("answers 200 when the database answers a query", async () => {
    const res = await request((await start()).getHttpServer()).get("/v1/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", db: "up" });
  });

  it("answers 503 when the database is unreachable, so a load balancer stops sending traffic", async () => {
    const brokenDb = {
      execute: () => Promise.reject(new Error("connect ECONNREFUSED")),
    };
    const res = await request((await start(brokenDb)).getHttpServer()).get("/v1/health");

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "error", db: "down" });
  });

  it("doesn't leak the driver's error message to the caller", async () => {
    const brokenDb = { execute: () => Promise.reject(new Error("password authentication failed for user app")) };
    const res = await request((await start(brokenDb)).getHttpServer()).get("/v1/health");

    expect(JSON.stringify(res.body)).not.toContain("password");
  });

  it("serves routes only under /v1, so a later /v2 can change shapes without breaking callers", async () => {
    const res = await request((await start()).getHttpServer()).get("/health");

    expect(res.status).toBe(404);
  });
});
