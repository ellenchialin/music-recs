import { describe, expect, it } from "vitest";
import { parseApiEnv } from "./env";

describe("parseApiEnv", () => {
  const DATABASE_URL = "postgres://app:app@localhost:5434/music";

  it("defaults the port to 3001, next to Nuxt's 3000", () => {
    expect(parseApiEnv({ DATABASE_URL })).toEqual({ DATABASE_URL, PORT: 3001 });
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
