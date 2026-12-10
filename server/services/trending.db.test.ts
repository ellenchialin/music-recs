import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { collectionItems, collections, visitors } from "../db/schema";
import { TRENDING_LIMIT, getTrending } from "./trending";

const db = getDb();
const now = new Date("2026-12-10T12:00:00Z");
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

beforeEach(async () => {
  await db.execute(sql`truncate visitors cascade`);
});

// `count` visitors, each with their own collection, save song `itunesId` `ago` ms before now. Each
// visitor was created `visitorAge` before the save (two days unless given). The iTunes ID doubles as
// a readable song number in assertions
async function saved(
  itunesId: number,
  count: number,
  ago: number,
  song: { title?: string; previewUrl?: string; visitorAge?: number } = {},
) {
  for (let i = 0; i < count; i++) {
    const visitorId = randomUUID();
    await db.insert(visitors).values({ id: visitorId, createdAt: new Date(now.getTime() - ago - (song.visitorAge ?? 2 * DAY)) });
    const [collection] = await db.insert(collections).values({ visitorId, name: "Saved" }).returning();
    await db.insert(collectionItems).values({
      collectionId: collection!.id,
      itunesId,
      artistMbid: randomUUID(),
      artist: `Artist ${itunesId}`,
      title: song.title ?? `Song ${itunesId}`,
      previewUrl: song.previewUrl ?? `https://audio.example/${itunesId}.m4a`,
      artworkUrl: null,
      position: 0,
      addedAt: new Date(now.getTime() - ago),
    });
  }
}

const songs = async () => (await getTrending({ db, now })).songs.map((s) => [s.itunesId, s.saves]);

describe("getTrending", () => {
  it("ranks songs by how many visitors saved them this week", async () => {
    await saved(1, 2, HOUR);
    await saved(2, 4, DAY);
    await saved(3, 3, 2 * DAY);

    expect(await songs()).toEqual([
      [2, 4],
      [3, 3],
      [1, 2],
    ]);
  });

  it("counts only saves from the last 7 days", async () => {
    await saved(1, 3, 7 * DAY + HOUR);
    await saved(1, 2, 7 * DAY - HOUR);

    expect(await songs()).toEqual([[1, 2]]);
  });

  it("leaves out a song only one visitor saved", async () => {
    await saved(1, 1, HOUR);
    await saved(2, 2, HOUR);

    expect(await songs()).toEqual([[2, 2]]);
  });

  // From the review (S1): each cookieless save makes a new visitor, so one script could otherwise
  // be a crowd. A day's wait makes fresh cookies worthless for stuffing the list
  it("doesn't count saves by visitors created less than a day before they saved", async () => {
    await saved(1, 5, HOUR, { visitorAge: 23 * HOUR });
    await saved(2, 2, HOUR, { visitorAge: 25 * HOUR });

    expect(await songs()).toEqual([[2, 2]]);
  });

  it("puts the more recently saved song first in a tie", async () => {
    await saved(1, 2, 3 * DAY);
    await saved(2, 2, HOUR);

    expect(await songs()).toEqual([
      [2, 2],
      [1, 2],
    ]);
  });

  it(`answers at most ${TRENDING_LIMIT} songs`, async () => {
    for (let n = 1; n <= TRENDING_LIMIT + 3; n++) await saved(n, 2, HOUR);

    expect(await songs()).toHaveLength(TRENDING_LIMIT);
  });

  it("shows the copy saved last when the song's cached details changed between saves", async () => {
    await saved(1, 1, 2 * DAY, { title: "Old title", previewUrl: "https://audio.example/old.m4a" });
    await saved(1, 1, HOUR, { title: "New title", previewUrl: "https://audio.example/new.m4a" });

    const { songs } = await getTrending({ db, now });

    expect(songs).toEqual([
      {
        itunesId: 1,
        artistMbid: expect.any(String),
        artist: "Artist 1",
        title: "New title",
        previewUrl: "https://audio.example/new.m4a",
        artworkUrl: null,
        saves: 2,
        lastSavedAt: new Date(now.getTime() - HOUR).toISOString(),
      },
    ]);
  });

  it("says which week it counted", async () => {
    expect(await getTrending({ db, now })).toEqual({ since: new Date(now.getTime() - 7 * DAY).toISOString(), songs: [] });
  });
});
