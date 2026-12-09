import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { collectionItems, collections, mbArtistSongs, mbArtists, visitors } from "../db/schema";
import {
  COLLECTION_LIMIT,
  CollectionFullError,
  getCollection,
  InvalidOrderError,
  removeSong,
  reorderSongs,
  saveSong,
  SongUnavailableError,
} from "./collections";

const db = getDb();
const now = new Date("2026-12-09T08:00:00Z");
const deps = { db, now };

beforeEach(async () => {
  await db.execute(sql`truncate visitors, mb_artists cascade`);
});

// An artist in the song cache. The iTunes ID doubles as a readable song number in assertions
async function cachedArtist(itunesId: number, song: Partial<typeof mbArtistSongs.$inferInsert> = {}) {
  const mbid = randomUUID();
  await db.insert(mbArtists).values({ mbid, name: `Artist ${itunesId}`, nameNorm: `artist ${itunesId}` });
  await db.insert(mbArtistSongs).values({
    artistMbid: mbid,
    fetchedAt: now,
    title: `Song ${itunesId}`,
    itunesId,
    previewUrl: `https://audio.example/${itunesId}.m4a`,
    artworkUrl: `https://art.example/${itunesId}.jpg`,
    songFetchedAt: now,
    ...song,
  });
  return mbid;
}

async function saveAll(visitorId: string, mbids: string[]) {
  for (const artistMbid of mbids) await saveSong(deps, { visitorId, artistMbid });
}

const ids = (c: { songs: { itunesId: number }[] }) => c.songs.map((s) => s.itunesId);

async function positions() {
  const rows = await db.select().from(collectionItems).orderBy(collectionItems.position);
  return rows.map((r) => [r.itunesId, r.position]);
}

describe("getCollection", () => {
  it("is empty for a visitor who never saved, and writes nothing: a GET must be safe to repeat", async () => {
    const c = await getCollection(deps, { visitorId: randomUUID() });

    expect(c).toEqual({ name: "Saved", songs: [], limit: COLLECTION_LIMIT });
    expect(await db.select().from(visitors)).toEqual([]);
  });

  it("shows only the visitor's own songs", async () => {
    const mine = randomUUID();
    await saveAll(randomUUID(), [await cachedArtist(1)]);

    expect((await getCollection(deps, { visitorId: mine })).songs).toEqual([]);
  });
});

describe("saveSong", () => {
  it("copies the song from the server's cache, so the client can't choose what gets stored", async () => {
    const visitorId = randomUUID();
    const artistMbid = await cachedArtist(1440833098);

    const c = await saveSong(deps, { visitorId, artistMbid });

    expect(c.songs).toEqual([
      {
        itunesId: 1440833098,
        artistMbid,
        artist: "Artist 1440833098",
        title: "Song 1440833098",
        previewUrl: "https://audio.example/1440833098.m4a",
        artworkUrl: "https://art.example/1440833098.jpg",
        addedAt: now,
      },
    ]);
  });

  it("creates the visitor and the collection on the first save", async () => {
    const visitorId = randomUUID();
    await saveSong(deps, { visitorId, artistMbid: await cachedArtist(1) });

    expect(await db.select().from(collections)).toMatchObject([{ visitorId, name: "Saved", updatedAt: now }]);
  });

  it("adds each new song at the end", async () => {
    const visitorId = randomUUID();
    await saveAll(visitorId, [await cachedArtist(1), await cachedArtist(2), await cachedArtist(3)]);

    expect(ids(await getCollection(deps, { visitorId }))).toEqual([1, 2, 3]);
    expect(await positions()).toEqual([
      [1, 0],
      [2, 1],
      [3, 2],
    ]);
  });

  it("does nothing when the song is already saved, so a retried request is harmless", async () => {
    const visitorId = randomUUID();
    const artistMbid = await cachedArtist(1);
    await saveSong(deps, { visitorId, artistMbid });

    const c = await saveSong({ db, now: new Date("2026-12-10T00:00:00Z") }, { visitorId, artistMbid });

    expect(c.songs).toHaveLength(1);
    expect(c.songs[0]?.addedAt).toEqual(now);
  });

  it.each([
    ["the artist isn't in the cache", async () => randomUUID()],
    ["its song hasn't been looked up", async () => cachedArtist(1, { title: null, itunesId: null, songFetchedAt: null })],
    ["iTunes doesn't have the artist", async () => cachedArtist(1, { itunesArtistId: null, title: null, itunesId: null })],
  ])("refuses when %s", async (_, artist) => {
    await expect(saveSong(deps, { visitorId: randomUUID(), artistMbid: await artist() })).rejects.toBeInstanceOf(SongUnavailableError);
  });

  it(`refuses song ${COLLECTION_LIMIT + 1} and leaves the collection as it was`, async () => {
    const visitorId = randomUUID();
    const mbids = await Promise.all(Array.from({ length: COLLECTION_LIMIT + 1 }, (_, i) => cachedArtist(i + 1)));
    await saveAll(visitorId, mbids.slice(0, COLLECTION_LIMIT));

    await expect(saveSong(deps, { visitorId, artistMbid: mbids[COLLECTION_LIMIT]! })).rejects.toBeInstanceOf(CollectionFullError);
    expect((await getCollection(deps, { visitorId })).songs).toHaveLength(COLLECTION_LIMIT);
  });

  it("still saves a song that is already in a full collection: it changes nothing", async () => {
    const visitorId = randomUUID();
    const mbids = await Promise.all(Array.from({ length: COLLECTION_LIMIT }, (_, i) => cachedArtist(i + 1)));
    await saveAll(visitorId, mbids);

    await expect(saveSong(deps, { visitorId, artistMbid: mbids[0]! })).resolves.toBeDefined();
  });

  it("saves different songs sent at the same moment, one after the other", async () => {
    const visitorId = randomUUID();
    await saveAll(visitorId, [await cachedArtist(100)]);
    const mbids = await Promise.all([1, 2, 3, 4, 5].map((n) => cachedArtist(n)));

    await Promise.all(mbids.map((artistMbid) => saveSong(deps, { visitorId, artistMbid })));

    expect((await getCollection(deps, { visitorId })).songs).toHaveLength(6);
    expect((await positions()).map(([, position]) => position)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("lets exactly as many simultaneous saves through as there is room for", async () => {
    const visitorId = randomUUID();
    const mbids = await Promise.all(Array.from({ length: COLLECTION_LIMIT + 1 }, (_, i) => cachedArtist(i + 1)));
    await saveAll(visitorId, mbids.slice(0, COLLECTION_LIMIT - 2));

    const results = await Promise.allSettled(mbids.slice(COLLECTION_LIMIT - 2).map((artistMbid) => saveSong(deps, { visitorId, artistMbid })));

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(results.filter((r) => r.status === "rejected").map((r) => r.reason)).toEqual([expect.any(CollectionFullError)]);
  });
});

describe("removeSong", () => {
  it("removes the song and closes the gap, keeping the order and when each was added", async () => {
    const visitorId = randomUUID();
    await saveAll(visitorId, [await cachedArtist(1), await cachedArtist(2), await cachedArtist(3)]);

    const c = await removeSong(deps, { visitorId, itunesId: 2 });

    expect(ids(c)).toEqual([1, 3]);
    expect(c.songs.every((s) => s.addedAt.getTime() === now.getTime())).toBe(true);
    expect(await positions()).toEqual([
      [1, 0],
      [3, 1],
    ]);
  });

  it("does nothing for a song that isn't saved, or a visitor with no collection", async () => {
    const visitorId = randomUUID();
    await saveAll(visitorId, [await cachedArtist(1)]);

    expect(ids(await removeSong(deps, { visitorId, itunesId: 999 }))).toEqual([1]);
    expect((await removeSong(deps, { visitorId: randomUUID(), itunesId: 1 })).songs).toEqual([]);
  });

  it("can't remove another visitor's song", async () => {
    const owner = randomUUID();
    await saveAll(owner, [await cachedArtist(1)]);
    await saveAll(randomUUID(), [await cachedArtist(2)]);

    await removeSong(deps, { visitorId: randomUUID(), itunesId: 1 });

    expect(ids(await getCollection(deps, { visitorId: owner }))).toEqual([1]);
  });
});

describe("reorderSongs", () => {
  it("puts the songs in the given order", async () => {
    const visitorId = randomUUID();
    await saveAll(visitorId, [await cachedArtist(1), await cachedArtist(2), await cachedArtist(3)]);

    const c = await reorderSongs(deps, { visitorId, itunesIds: [3, 1, 2] });

    expect(ids(c)).toEqual([3, 1, 2]);
    expect(ids(await getCollection(deps, { visitorId }))).toEqual([3, 1, 2]);
  });

  it.each([
    ["leaves a song out", [1, 2]],
    ["adds a song that isn't saved", [1, 2, 3, 4]],
    ["repeats a song", [1, 1, 2]],
  ])("refuses an order that %s, and changes nothing", async (_, itunesIds) => {
    const visitorId = randomUUID();
    await saveAll(visitorId, [await cachedArtist(1), await cachedArtist(2), await cachedArtist(3)]);

    await expect(reorderSongs(deps, { visitorId, itunesIds })).rejects.toBeInstanceOf(InvalidOrderError);
    expect(ids(await getCollection(deps, { visitorId }))).toEqual([1, 2, 3]);
  });
});
