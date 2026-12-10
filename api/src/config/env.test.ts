import { describe, expect, it } from "vitest";
import { parseApiEnv } from "./env";

describe("parseApiEnv", () => {
  const DATABASE_URL = "postgres://app:app@localhost:5434/music";

  it("defaults the port to 3001, next to Nuxt's 3000, and Redis to the Docker container", () => {
    expect(parseApiEnv({ DATABASE_URL })).toEqual({ DATABASE_URL, PORT: 3001, REDIS_URL: "redis://localhost:6380" });
  });

  it("takes a hosted Redis over TLS", () => {
    expect(parseApiEnv({ DATABASE_URL, REDIS_URL: "rediss://default:pw@example.upstash.io:6379" }).REDIS_URL).toMatch(/^rediss:/);
  });

  it("refuses a Redis URL that isn't one", () => {
    expect(() => parseApiEnv({ DATABASE_URL, REDIS_URL: "http://localhost:6380" })).toThrow(/REDIS_URL/);
  });

  it("reads the port from a string, as environment variables always are", () => {
    expect(parseApiEnv({ DATABASE_URL, PORT: "4000" }).PORT).toBe(4000);
  });

  it("refuses a URL that isn't Postgres", () => {
    expect(() => parseApiEnv({ DATABASE_URL: "mysql://x@localhost/db" })).toThrow(/DATABASE_URL/);
  });

  it("names the broken variables without echoing their values, which may be secrets", () => {
    const secret = "postgres-but-not-a-url-s3cret";
    expect(() => parseApiEnv({ DATABASE_URL: secret })).toThrow(expect.objectContaining({ message: expect.not.stringContaining(secret) }));
  });
});
