import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "./client";
import { visitors } from "./schema";

const db = getDb();

beforeEach(async () => {
  await db.execute(sql`truncate visitors cascade`);
});

describe("visitors", () => {
  it("only needs an id; created_at is filled by the database", async () => {
    const id = randomUUID();
    const [row] = await db.insert(visitors).values({ id }).returning();
    expect(row?.id).toBe(id);
    expect(row?.createdAt).toBeInstanceOf(Date);
  });
});
