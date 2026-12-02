import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { mbArtists } from "../db/schema";
import { ItunesError } from "../itunes/client";
import artistsJungle from "../itunes/fixtures/artists-jungle.json";
import lookup from "../itunes/fixtures/lookup-songs.json";
import { artistSearchResponse, lookupResponse, type ItunesArtist, type ItunesSong } from "../itunes/schemas";
import { getArtistSong, getCachedArtistSong } from "./artist-songs";

const db = getDb();
const JUNGLE = { mbid: "6bbb3983-ce8a-4971-96e0-7cae73268fc4", name: "Jungle", tags: ["electronic", "funk"] };
const jungles = artistSearchResponse.parse(artistsJungle.body);
const songs = lookupResponse.parse(lookup.body);

const day = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-03T12:00:00Z");
const later = (days: number) => new Date(now.getTime() + days * day);

// Fakes that record every call. Songs are per store; a store not listed has none
function fakes({
  appleId = 825833522 as number | null,
  artists = jungles as ItunesArtist[],
  stores = { TW: songs } as Partial<Record<string, ItunesSong[]>>,
  fail,
}: { appleId?: number | null; artists?: ItunesArtist[]; stores?: Partial<Record<string, ItunesSong[]>>; fail?: Error } = {}) {
  const calls: string[] = [];
  return {
    calls,
    deps: (at: Date) => ({
      db,
      now: at,
      musicbrainz: {
        getAppleMusicArtistId: async (mbid: string) => {
          calls.push(`apple ${mbid}`);
          return appleId;
        },
      },
      itunes: {
        searchArtists: async (term: string, { country = "TW" } = {}) => {
          calls.push(`artists ${country} ${term}`);
          return artists;
        },
        lookupSongs: async (id: number, { country = "TW" } = {}) => {
          calls.push(`songs ${country} ${id}`);
          if (fail) throw fail;
          return stores[country] ?? [];
        },
      },
    }),
  };
}

beforeEach(async () => {
  await db.execute(sql`truncate mb_artists cascade`);
  await db.insert(mbArtists).values({ mbid: JUNGLE.mbid, name: JUNGLE.name, nameNorm: "jungle" });
});

describe("getArtistSong", () => {
  it("finds the artist through MusicBrainz's Apple Music link and stores their most popular song", async () => {
    const f = fakes();

    const song = await getArtistSong(f.deps(now), JUNGLE);

    expect(song).toMatchObject({ title: "Casio", itunesArtistId: 825833522, fetchedAt: now });
    expect(song?.previewUrl).toMatch(/^https:\/\//);
    expect(f.calls).toEqual([`apple ${JUNGLE.mbid}`, "songs TW 825833522"]);
  });

  // Without a link, iTunes' artist search; its US store names genres in English, like the tags
  it("searches iTunes artists by name when there's no Apple Music link, using the tags to choose", async () => {
    const f = fakes({ appleId: null });

    const song = await getArtistSong(f.deps(now), { ...JUNGLE, tags: ["hip hop"] });

    expect(f.calls.slice(0, 3)).toEqual([`apple ${JUNGLE.mbid}`, "artists US Jungle", "songs TW 1372483140"]);
    expect(song).toMatchObject({ itunesArtistId: 1372483140, title: null });
  });

  it("tries the next store when the artist has no songs in the first", async () => {
    const f = fakes({ stores: { US: songs } });

    const song = await getArtistSong(f.deps(now), JUNGLE);

    expect(f.calls.filter((c) => c.startsWith("songs"))).toEqual(["songs TW 825833522", "songs US 825833522"]);
    expect(song?.title).toBe("Casio");
  });

  it("answers from the database for 30 days", async () => {
    await getArtistSong(fakes().deps(now), JUNGLE);
    const f = fakes();

    const song = await getArtistSong(f.deps(later(29)), JUNGLE);

    expect(f.calls).toEqual([]);
    expect(song?.title).toBe("Casio");
  });

  it("remembers an artist with no song anywhere, instead of asking every time", async () => {
    await getArtistSong(fakes({ stores: {} }).deps(now), JUNGLE);
    const f = fakes();

    const song = await getArtistSong(f.deps(later(1)), JUNGLE);

    expect(f.calls).toEqual([]);
    expect(song).toMatchObject({ title: null, previewUrl: null });
  });

  it("remembers an artist iTunes doesn't have, without looking up songs", async () => {
    const f = fakes({ appleId: null, artists: [] });

    const song = await getArtistSong(f.deps(now), JUNGLE);

    expect(song).toMatchObject({ itunesArtistId: null, title: null });
    expect(f.calls.some((c) => c.startsWith("songs"))).toBe(false);
  });

  // Errors aren't cached, so the next request tries again
  it("stores nothing when a lookup fails", async () => {
    const f = fakes({ fail: new ItunesError("song lookup: HTTP 503", 503) });

    await expect(getArtistSong(f.deps(now), JUNGLE)).rejects.toBeInstanceOf(ItunesError);
    expect(await getCachedArtistSong({ db, now }, JUNGLE.mbid)).toBeNull();
  });
});

describe("getCachedArtistSong", () => {
  it("returns a fresh row without calling anything, and null once it's stale", async () => {
    await getArtistSong(fakes().deps(now), JUNGLE);

    expect((await getCachedArtistSong({ db, now: later(29) }, JUNGLE.mbid))?.title).toBe("Casio");
    expect(await getCachedArtistSong({ db, now: later(31) }, JUNGLE.mbid)).toBeNull();
  });
});
