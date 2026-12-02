import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { mbArtists } from "../db/schema";
import { createMusicbrainzClient } from "../musicbrainz/client";
import searchJungle from "../musicbrainz/fixtures/search-jungle.json";
import { searchArtistSuggestions } from "./artist-search";

const db = getDb();
const now = new Date("2026-12-03T12:00:00Z");

const JUNGLE = "6bbb3983-ce8a-4971-96e0-7cae73268fc4";
const JUNGLE_BROTHERS = "ce3bc975-a76f-415b-a6cd-1e568c5714dd";
const JUNGLE_TRIO = "ed3b3ee8-121e-4c61-9bec-2ead22a44ac1";

// The real MusicBrainz client over the recorded "jungle" search; ListenBrainz counts are fakes
function deps({ listeners = {} as Record<string, number>, popularityFails = false } = {}) {
  const calls: string[] = [];
  const fetch = async (input: string | URL | Request) => {
    calls.push(`musicbrainz ${new URL(input instanceof Request ? input.url : input).searchParams.get("query")}`);
    return new Response(JSON.stringify(searchJungle.body), { status: 200 });
  };
  return {
    calls,
    deps: {
      db,
      now,
      musicbrainz: createMusicbrainzClient({ fetch }),
      listenbrainz: {
        getPopularity: async (mbids: string[]) => {
          calls.push(`listenbrainz ${mbids.length}`);
          if (popularityFails) throw new Error("ListenBrainz down");
          return new Map(mbids.map((m) => [m, { listeners: listeners[m] ?? 0, listens: 0 }]));
        },
      },
    },
  };
}

beforeEach(async () => {
  await db.execute(sql`truncate mb_artists cascade`);
});

describe("searchArtistSuggestions", () => {
  it("suggests MusicBrainz's matches with their MBID and disambiguation", async () => {
    const d = deps();

    const found = await searchArtistSuggestions(d.deps, "jungle");

    expect(found[0]).toEqual({ name: "Jungle", mbid: JUNGLE, disambiguation: "London modern soul collective", listeners: 0 });
    expect(found.map((s) => s.mbid)).toContain(JUNGLE_BROTHERS);
  });

  // Enter takes the top suggestion, so typing a name in full must put that name first, even when
  // a longer name has more listeners
  it("puts exact name matches first, the one with more listeners first among them", async () => {
    const d = deps({ listeners: { [JUNGLE_BROTHERS]: 900_000, [JUNGLE]: 500_000, [JUNGLE_TRIO]: 2_000 } });

    const found = await searchArtistSuggestions(d.deps, "Jungle");

    expect(found.slice(0, 3).map((s) => s.mbid)).toEqual([JUNGLE, JUNGLE_TRIO, JUNGLE_BROTHERS]);
  });

  it("asks MusicBrainz once and ListenBrainz once", async () => {
    const d = deps();

    await searchArtistSuggestions(d.deps, "jungle");

    expect(d.calls).toEqual(["musicbrainz jungle", "listenbrainz 5"]);
  });

  // Type-ahead finds them locally next time, and a seed picked from them already has a row
  it("stores the artists it found, keeping data already looked up", async () => {
    await db.insert(mbArtists).values({ mbid: JUNGLE, name: "Jungle", nameNorm: "jungle", tags: ["funk"], infoFetchedAt: now });

    await searchArtistSuggestions(deps().deps, "jungle");

    const rows = await db.select().from(mbArtists);
    expect(rows).toHaveLength(5);
    expect(rows.find((r) => r.mbid === JUNGLE)).toMatchObject({ tags: ["funk"], infoFetchedAt: now });
    const [trio] = await db.select().from(mbArtists).where(eq(mbArtists.mbid, JUNGLE_TRIO));
    expect(trio).toMatchObject({ nameNorm: "jungle", disambiguation: "free jazz trio Mat Walerian, Matthew Shipp and Hamid Drake" });
  });

  it("still suggests, unranked by listeners, when ListenBrainz fails", async () => {
    const found = await searchArtistSuggestions(deps({ popularityFails: true }).deps, "jungle");

    expect(found[0]).toMatchObject({ mbid: JUNGLE, listeners: null });
  });
});
