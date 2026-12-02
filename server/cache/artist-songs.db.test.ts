import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { mbArtists } from "../db/schema";
import { ItunesError } from "../itunes/client";
import { MusicbrainzError } from "../musicbrainz/client";
import artistsJungle from "../itunes/fixtures/artists-jungle.json";
import lookup from "../itunes/fixtures/lookup-songs.json";
import { artistSearchResponse, lookupResponse, type ItunesArtist, type ItunesSong } from "../itunes/schemas";
import { getArtistSongs, getCachedArtistSong } from "./artist-songs";

const db = getDb();
const JUNGLE = { mbid: "6bbb3983-ce8a-4971-96e0-7cae73268fc4", name: "Jungle", tags: ["electronic", "funk"] };
const STEVE_LACY = { mbid: "3a7c5c11-9e1b-4a4e-9a11-6c2f1a3e5b9d", name: "Steve Lacy", tags: ["soul"] };
const JUNGLE_ID = 825833522;
const STEVE_LACY_ID = 53698;
const jungles = artistSearchResponse.parse(artistsJungle.body);
const songs = lookupResponse.parse(lookup.body);

const day = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-03T12:00:00Z");
const later = (days: number) => new Date(now.getTime() + days * day);

type Stores = Partial<Record<string, ItunesSong[]>>;

// Fakes that record every call. Songs are per store; a store not listed has none. A lookup
// answers only the asked artists' songs, as iTunes does
function fakes({
  apple = { [JUNGLE.mbid]: JUNGLE_ID, [STEVE_LACY.mbid]: STEVE_LACY_ID } as Record<string, number | null>,
  artists = jungles as ItunesArtist[],
  stores = { TW: songs } as Stores,
  failSongs,
  failApple = [] as string[],
  appleError = new Error("MusicBrainz 503"),
}: {
  apple?: Record<string, number | null>;
  artists?: ItunesArtist[];
  stores?: Stores;
  failSongs?: Error;
  failApple?: string[];
  appleError?: Error;
} = {}) {
  const calls: string[] = [];
  return {
    calls,
    deps: (at: Date) => ({
      db,
      now: at,
      musicbrainz: {
        getAppleMusicArtistId: async (mbid: string) => {
          calls.push(`apple ${mbid}`);
          if (failApple.includes(mbid)) throw appleError;
          return apple[mbid] ?? null;
        },
        // Tags for an artist without a link, when the caller didn't pass any
        getArtists: async (mbids: string[]) => {
          calls.push(`tags ${mbids.join(" ")}`);
          return new Map();
        },
      },
      itunes: {
        searchArtists: async (term: string, { country = "TW" } = {}) => {
          calls.push(`artists ${country} ${term}`);
          return artists;
        },
        lookupSongs: async (ids: number[], { country = "TW" } = {}) => {
          calls.push(`songs ${country} ${ids.join(",")}`);
          if (failSongs) throw failSongs;
          return (stores[country] ?? []).filter((s) => s.artistId !== null && ids.includes(s.artistId));
        },
      },
    }),
  };
}

const songCalls = (calls: string[]) => calls.filter((c) => c.startsWith("songs"));

beforeEach(async () => {
  await db.execute(sql`truncate mb_artists cascade`);
  await db.insert(mbArtists).values([
    { mbid: JUNGLE.mbid, name: JUNGLE.name, nameNorm: "jungle" },
    { mbid: STEVE_LACY.mbid, name: STEVE_LACY.name, nameNorm: "steve lacy" },
  ]);
});

describe("getArtistSongs", () => {
  it("finds the artist through MusicBrainz's Apple Music link and stores their most popular song", async () => {
    const f = fakes();

    const found = await getArtistSongs(f.deps(now), [JUNGLE]);

    expect(found.get(JUNGLE.mbid)).toMatchObject({ title: "Casio", itunesArtistId: JUNGLE_ID });
    expect(found.get(JUNGLE.mbid)?.previewUrl).toMatch(/^https:\/\//);
    expect(f.calls).toEqual([`apple ${JUNGLE.mbid}`, `songs TW ${JUNGLE_ID}`]);
  });

  // The site-wide iTunes budget is 20 a minute; a list is up to ten records
  it("looks up the whole list's songs in one request per store", async () => {
    const f = fakes();

    const found = await getArtistSongs(f.deps(now), [JUNGLE, STEVE_LACY]);

    expect(songCalls(f.calls)).toEqual([`songs TW ${JUNGLE_ID},${STEVE_LACY_ID}`]);
    expect(found.get(JUNGLE.mbid)?.title).toBe("Casio");
    expect(found.get(STEVE_LACY.mbid)?.itunesArtistId).toBe(STEVE_LACY_ID);
  });

  it("asks the next store only about the artists still without a song", async () => {
    const f = fakes({ stores: { TW: songs.filter((s) => s.artistId === JUNGLE_ID), US: songs } });

    const found = await getArtistSongs(f.deps(now), [JUNGLE, STEVE_LACY]);

    expect(songCalls(f.calls)).toEqual([`songs TW ${JUNGLE_ID},${STEVE_LACY_ID}`, `songs US ${STEVE_LACY_ID}`]);
    expect(found.get(STEVE_LACY.mbid)?.title).not.toBeNull();
  });

  // Without a link, iTunes' artist search; its US store names genres in English, like the tags
  it("searches iTunes artists by name when there's no Apple Music link, using the tags to choose", async () => {
    const f = fakes({ apple: {} });

    const found = await getArtistSongs(f.deps(now), [{ ...JUNGLE, tags: ["hip hop"] }]);

    expect(f.calls.slice(0, 3)).toEqual([`apple ${JUNGLE.mbid}`, "artists US Jungle", "songs TW 1372483140"]);
    expect(found.get(JUNGLE.mbid)).toMatchObject({ itunesArtistId: 1372483140, title: null });
  });

  it("answers from the database for 30 days", async () => {
    await getArtistSongs(fakes().deps(now), [JUNGLE]);
    const f = fakes();

    const found = await getArtistSongs(f.deps(later(29)), [JUNGLE]);

    expect(f.calls).toEqual([]);
    expect(found.get(JUNGLE.mbid)?.title).toBe("Casio");
  });

  it("remembers an artist with no song anywhere, instead of asking every time", async () => {
    await getArtistSongs(fakes({ stores: {} }).deps(now), [JUNGLE]);
    const f = fakes();

    const found = await getArtistSongs(f.deps(later(1)), [JUNGLE]);

    expect(f.calls).toEqual([]);
    expect(found.get(JUNGLE.mbid)).toMatchObject({ title: null, previewUrl: null });
  });

  it("remembers an artist iTunes doesn't have, without looking up songs", async () => {
    const f = fakes({ apple: {}, artists: [] });

    const found = await getArtistSongs(f.deps(now), [JUNGLE]);

    expect(found.get(JUNGLE.mbid)).toMatchObject({ itunesArtistId: null, title: null });
    expect(songCalls(f.calls)).toEqual([]);
  });

  // Review S2: a failed song lookup used to throw away the MusicBrainz answer too
  it("leaves artists out when the song lookup fails, but keeps their iTunes artist for the retry", async () => {
    const failing = fakes({ failSongs: new ItunesError("song lookup: HTTP 429", 429) });
    const first = await getArtistSongs(failing.deps(now), [JUNGLE, STEVE_LACY]);
    expect(first.size).toBe(0);
    expect(await getCachedArtistSong({ db, now }, JUNGLE.mbid)).toBeNull();
    const f = fakes();

    const found = await getArtistSongs(f.deps(now), [JUNGLE, STEVE_LACY]);

    expect(f.calls).toEqual([`songs TW ${JUNGLE_ID},${STEVE_LACY_ID}`]);
    expect(found.get(JUNGLE.mbid)?.title).toBe("Casio");
  });

  it("still finds the others' songs when one artist's lookup fails", async () => {
    const f = fakes({ failApple: [STEVE_LACY.mbid] });

    const found = await getArtistSongs(f.deps(now), [JUNGLE, STEVE_LACY]);

    expect([...found.keys()]).toEqual([JUNGLE.mbid]);
    expect(songCalls(f.calls)).toEqual([`songs TW ${JUNGLE_ID}`]);
  });

  // Review S1/S2: the visitor's (or the site's) MusicBrainz budget is spent; the song can still load
  it("searches iTunes by name when the Apple Music link is skipped for budget", async () => {
    const f = fakes({ failApple: [JUNGLE.mbid], appleError: new MusicbrainzError("skipped, over this visitor's allowance", 429) });

    const found = await getArtistSongs(f.deps(now), [{ ...JUNGLE, tags: ["hip hop"] }]);

    expect(f.calls.slice(0, 2)).toEqual([`apple ${JUNGLE.mbid}`, "artists US Jungle"]);
    expect(found.get(JUNGLE.mbid)).toMatchObject({ itunesArtistId: 1372483140 });
  });

  it("finds the iTunes artist again after 30 days, and its song with it", async () => {
    await getArtistSongs(fakes().deps(now), [JUNGLE]);
    const f = fakes();

    await getArtistSongs(f.deps(later(31)), [JUNGLE]);

    expect(f.calls).toEqual([`apple ${JUNGLE.mbid}`, `songs TW ${JUNGLE_ID}`]);
  });
});

describe("getCachedArtistSong", () => {
  it("returns a fresh row without calling anything, and null once it's stale", async () => {
    await getArtistSongs(fakes().deps(now), [JUNGLE]);

    expect((await getCachedArtistSong({ db, now: later(29) }, JUNGLE.mbid))?.title).toBe("Casio");
    expect(await getCachedArtistSong({ db, now: later(31) }, JUNGLE.mbid)).toBeNull();
  });
});
