import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "./client";
import { collectionItems, collections, visitors } from "./schema";

const db = getDb();

// Postgres error codes, which drizzle keeps on the wrapped error's cause
const UNIQUE_VIOLATION = { cause: { code: "23505" } };
const CHECK_VIOLATION = { cause: { code: "23514" } };

beforeEach(async () => {
  await db.execute(sql`truncate visitors cascade`);
});

async function visitor() {
  const id = randomUUID();
  await db.insert(visitors).values({ id });
  return id;
}

async function collection(visitorId: string, name = "Late night") {
  const [row] = await db.insert(collections).values({ visitorId, name }).returning();
  return row!;
}

function item(collectionId: string, itunesId: number, position: number, artistMbid = randomUUID()) {
  return {
    collectionId,
    itunesId,
    position,
    artistMbid,
    artist: "Kokoroko",
    title: "Abusey Junction",
    previewUrl: "https://audio-ssl.itunes.apple.com/preview.m4a",
    artworkUrl: null,
  };
}

describe("collections", () => {
  it("gets its id and timestamps from the database", async () => {
    const row = await collection(await visitor());

    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(row.createdAt).toBeInstanceOf(Date);
    expect(row.updatedAt).toBeInstanceOf(Date);
  });

  it("refuses a second collection for the same visitor, whatever its name", async () => {
    const v = await visitor();
    await collection(v, "Late night");

    await expect(collection(v, "Workout")).rejects.toMatchObject(UNIQUE_VIOLATION);
  });

  it("lets only one of two simultaneous creates through, with no lock in our code", async () => {
    const v = await visitor();

    const results = await Promise.allSettled([collection(v, "A"), collection(v, "B")]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: UNIQUE_VIOLATION });
  });

  it("lets two visitors use the same name", async () => {
    await collection(await visitor(), "Late night");

    await expect(collection(await visitor(), "Late night")).resolves.toBeDefined();
  });

  it.each([
    ["empty", ""],
    ["longer than 60 characters", "x".repeat(61)],
  ])("refuses a name that is %s", async (_, name) => {
    await expect(collection(await visitor(), name)).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it("goes away with its visitor, items included", async () => {
    const v = await visitor();
    const c = await collection(v);
    await db.insert(collectionItems).values(item(c.id, 1, 0));

    await db.delete(visitors).where(eq(visitors.id, v));

    expect(await db.select().from(collections)).toEqual([]);
    expect(await db.select().from(collectionItems)).toEqual([]);
  });
});

describe("collection_items", () => {
  it("refuses the same song twice in one collection", async () => {
    const c = await collection(await visitor());
    await db.insert(collectionItems).values(item(c.id, 1440833098, 0));

    await expect(db.insert(collectionItems).values(item(c.id, 1440833098, 1))).rejects.toMatchObject(UNIQUE_VIOLATION);
  });

  it("refuses a second song by the same artist in one collection: the artist is what the Save button names", async () => {
    const c = await collection(await visitor());
    const artist = randomUUID();
    await db.insert(collectionItems).values(item(c.id, 1, 0, artist));

    await expect(db.insert(collectionItems).values(item(c.id, 2, 1, artist))).rejects.toMatchObject(UNIQUE_VIOLATION);
  });

  it("allows the same song in two visitors' collections", async () => {
    const a = await collection(await visitor());
    const b = await collection(await visitor());
    await db.insert(collectionItems).values(item(a.id, 1440833098, 0));

    await expect(db.insert(collectionItems).values(item(b.id, 1440833098, 0))).resolves.toBeDefined();
  });

  it("refuses two songs at the same position, so the order is never ambiguous", async () => {
    const c = await collection(await visitor());
    await db.insert(collectionItems).values(item(c.id, 1, 0));

    await expect(db.insert(collectionItems).values(item(c.id, 2, 0))).rejects.toMatchObject(UNIQUE_VIOLATION);
  });

  it("holds at most 20 songs: positions run from 0 to 19", async () => {
    const c = await collection(await visitor());
    await db.insert(collectionItems).values(Array.from({ length: 20 }, (_, i) => item(c.id, i + 1, i)));

    await expect(db.insert(collectionItems).values(item(c.id, 21, 20))).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it("refuses a negative position", async () => {
    const c = await collection(await visitor());

    await expect(db.insert(collectionItems).values(item(c.id, 1, -1))).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it("gets added_at from the database", async () => {
    const c = await collection(await visitor());
    const [row] = await db.insert(collectionItems).values(item(c.id, 1, 0)).returning();

    expect(row?.addedAt).toBeInstanceOf(Date);
  });
});
