import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { artistWarmRequests, mbArtists } from "../db/schema";
import { requestArtistWarm } from "./warm-requests";

const db = getDb();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

beforeEach(async () => {
  await db.execute(sql`truncate mb_artists cascade`);
  await db.insert(mbArtists).values([1, 2].map((n) => ({ mbid: id(n), name: `Artist ${n}`, nameNorm: `artist ${n}` })));
});

describe("requestArtistWarm", () => {
  it("leaves one request per artist for the worker, keeping the first one's time", async () => {
    await requestArtistWarm(db, [id(1)], new Date("2026-12-10T10:00:00Z"));
    await requestArtistWarm(db, [id(1), id(2)], new Date("2026-12-10T10:05:00Z"));

    const rows = await db.select().from(artistWarmRequests).orderBy(artistWarmRequests.mbid);
    expect(rows).toEqual([
      { mbid: id(1), requestedAt: new Date("2026-12-10T10:00:00Z") },
      { mbid: id(2), requestedAt: new Date("2026-12-10T10:05:00Z") },
    ]);
  });

  it("asks nothing of the database for no artists", async () => {
    await expect(requestArtistWarm(db, [], new Date())).resolves.toBeUndefined();
    expect(await db.select().from(artistWarmRequests)).toEqual([]);
  });
});
