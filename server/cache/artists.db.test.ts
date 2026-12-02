import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { mbArtistSimilar, mbArtists } from "../db/schema";
import { createListenbrainzClient } from "../listenbrainz/client";
import popularity from "../listenbrainz/fixtures/popularity-three-artists.json";
import twoSeeds from "../listenbrainz/fixtures/similar-two-artists.json";
import { createMusicbrainzClient } from "../musicbrainz/client";
import byMbid from "../musicbrainz/fixtures/artists-by-mbid.json";
import { getArtistsByMbid, getListeners, getSimilarArtists } from "./artists";

const db = getDb();

const NUBYA_GARCIA = "42dd1862-7255-47ed-8584-651abce3bf53";
const JUNGLE = "6bbb3983-ce8a-4971-96e0-7cae73268fc4";
const UTADA = "b539e453-c4fe-47e3-8a07-8517eac74429";
const SOMBR = "502cf908-9921-48bc-bf0e-265c881c0156";
const MOSES_BOYD = "90c07789-6d90-4b86-9780-0a954cc4469c";

const day = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-03T12:00:00Z");
const later = (days: number) => new Date(now.getTime() + days * day);

// The real clients over recorded responses; each request is kept, so tests see what was asked
function recorded(body: unknown) {
  const requests: Request[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    requests.push(new Request(input, init));
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return { fetch, requests };
}

function clients({ similar = twoSeeds.body as unknown } = {}) {
  const mb = recorded(byMbid.body);
  const lbSimilar = recorded(similar);
  const lbPopularity = recorded(popularity.body);
  const listenbrainz = {
    getSimilar: createListenbrainzClient({ fetch: lbSimilar.fetch }).getSimilar,
    getPopularity: createListenbrainzClient({ fetch: lbPopularity.fetch }).getPopularity,
  };
  return {
    deps: (at: Date) => ({ db, musicbrainz: createMusicbrainzClient({ fetch: mb.fetch }), listenbrainz, now: at }),
    mb: mb.requests,
    similar: lbSimilar.requests,
    popularity: lbPopularity.requests,
  };
}

const askedFor = (req: Request) => new URL(req.url).searchParams.get("query");

beforeEach(async () => {
  await db.execute(sql`truncate mb_artists cascade`);
});

describe("getArtistsByMbid", () => {
  it("looks up unknown artists in one MusicBrainz call and stores name, disambiguation and tags", async () => {
    const c = clients();

    const artists = await getArtistsByMbid(c.deps(now), [NUBYA_GARCIA, JUNGLE]);

    expect(c.mb).toHaveLength(1);
    expect(artists.get(JUNGLE)).toMatchObject({ name: "Jungle", disambiguation: "London modern soul collective" });
    expect(artists.get(JUNGLE)!.tags.length).toBeGreaterThan(0);
    const [row] = await db.select().from(mbArtists).where(eq(mbArtists.mbid, NUBYA_GARCIA));
    expect(row).toMatchObject({ name: "Nubya Garcia", nameNorm: "nubya garcia", infoFetchedAt: now });
  });

  it("answers from the database for 30 days", async () => {
    const c = clients();
    await getArtistsByMbid(c.deps(now), [NUBYA_GARCIA]);

    const artists = await getArtistsByMbid(c.deps(later(29)), [NUBYA_GARCIA]);

    expect(c.mb).toHaveLength(1);
    expect(artists.get(NUBYA_GARCIA)?.name).toBe("Nubya Garcia");
  });

  it("asks again only for the artists that went stale", async () => {
    const c = clients();
    await getArtistsByMbid(c.deps(now), [NUBYA_GARCIA]);
    await getArtistsByMbid(c.deps(later(20)), [JUNGLE]);

    await getArtistsByMbid(c.deps(later(31)), [NUBYA_GARCIA, JUNGLE]);

    expect(c.mb).toHaveLength(3);
    expect(askedFor(c.mb[2]!)).toBe(`arid:${NUBYA_GARCIA}`);
  });

  it("leaves out MBIDs MusicBrainz doesn't return, and never sends malformed ones", async () => {
    const c = clients();

    const artists = await getArtistsByMbid(c.deps(now), [SOMBR, "not-an-mbid"]);

    expect(artists.has(SOMBR)).toBe(false);
    expect(askedFor(c.mb[0]!)).toBe(`arid:${SOMBR}`);
  });

  it("fills in an artist first stored from a similar list, with only a name", async () => {
    const c = clients();
    await db.insert(mbArtists).values({ mbid: UTADA, name: "Utada", nameNorm: "utada" });

    const artists = await getArtistsByMbid(c.deps(now), [UTADA]);

    expect(c.mb).toHaveLength(1);
    expect(artists.get(UTADA)).toMatchObject({ name: "宇多田ヒカル", disambiguation: "Japanese-American singer-songwriter" });
  });
});

describe("getSimilarArtists", () => {
  async function seeds(c: ReturnType<typeof clients>, at = now) {
    const found = await getArtistsByMbid(c.deps(at), [NUBYA_GARCIA, JUNGLE]);
    return [found.get(NUBYA_GARCIA)!, found.get(JUNGLE)!];
  }

  it("gets every stale seed's list in one ListenBrainz call, best match first at 1", async () => {
    const c = clients();

    const similar = await getSimilarArtists(c.deps(now), await seeds(c));

    expect(c.similar).toHaveLength(1);
    const nubya = similar.get(NUBYA_GARCIA)!;
    expect(nubya[0]).toEqual({ mbid: MOSES_BOYD, name: "Moses Boyd", disambiguation: null, match: 1 });
    expect(nubya.every((a, i) => i === 0 || a.match <= nubya[i - 1]!.match)).toBe(true);
    expect(similar.get(JUNGLE)![0]!.match).toBe(1);
  });

  it("stores the similar artists as artists, so type-ahead can find them, without marking them looked up", async () => {
    const c = clients();

    await getSimilarArtists(c.deps(now), await seeds(c));

    const [moses] = await db.select().from(mbArtists).where(eq(mbArtists.mbid, MOSES_BOYD));
    expect(moses).toMatchObject({ name: "Moses Boyd", nameNorm: "moses boyd", infoFetchedAt: null });
  });

  it("answers from the database for 30 days", async () => {
    const c = clients();
    await getSimilarArtists(c.deps(now), await seeds(c));

    const similar = await getSimilarArtists(c.deps(later(29)), await seeds(c, later(29)));

    expect(c.similar).toHaveLength(1);
    expect(similar.get(NUBYA_GARCIA)!.length).toBeGreaterThan(0);
  });

  it("remembers a seed ListenBrainz has no data for, instead of asking every time", async () => {
    const c = clients({ similar: [] });
    const [nubya] = await seeds(c);

    expect((await getSimilarArtists(c.deps(now), [nubya!])).get(NUBYA_GARCIA)).toEqual([]);
    const [again] = await seeds(c, later(1));
    await getSimilarArtists(c.deps(later(1)), [again!]);

    expect(c.similar).toHaveLength(1);
  });

  it("replaces a stale list as a whole", async () => {
    const c = clients();
    const [nubya] = await seeds(c);
    await getSimilarArtists(c.deps(now), [nubya!]);

    const empty = clients({ similar: [] });
    const [stale] = await seeds(empty, later(31));
    const similar = await getSimilarArtists(empty.deps(later(31)), [stale!]);

    expect(similar.get(NUBYA_GARCIA)).toEqual([]);
    expect(await db.select().from(mbArtistSimilar).where(eq(mbArtistSimilar.artistMbid, NUBYA_GARCIA))).toEqual([]);
  });
});

// Two visitors recommending from the same stale seeds in a different order at the same moment
describe("concurrent refreshes", () => {
  it("both succeed when two requests refresh the same seeds in opposite order", async () => {
    const c = clients();
    const seeds = [...(await getArtistsByMbid(c.deps(now), [NUBYA_GARCIA, JUNGLE])).values()];

    const [a, b] = await Promise.all([
      getSimilarArtists(c.deps(now), seeds),
      getSimilarArtists(c.deps(now), [...seeds].reverse()),
    ]);

    expect(a.get(NUBYA_GARCIA)!.length).toBeGreaterThan(0);
    expect(b.get(NUBYA_GARCIA)).toEqual(a.get(NUBYA_GARCIA));
    const stored = await db.select().from(mbArtistSimilar).where(eq(mbArtistSimilar.artistMbid, NUBYA_GARCIA));
    expect(stored).toHaveLength(a.get(NUBYA_GARCIA)!.length);
  });

  // Each seed is in the other's list, so each request's foreign keys point at the seed the other
  // is refreshing
  it("both succeed when each request's seed is in the other's similar list", async () => {
    const [x, y] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
    const listenbrainz = {
      getSimilar: async (mbids: string[]) =>
        new Map(mbids.map((m) => [m, [{ mbid: m === x ? y : x, name: m === x ? "Y" : "X", disambiguation: null, score: 1 }]])),
      getPopularity: async () => new Map(),
    };
    for (let round = 0; round < 10; round++) {
      await db.execute(sql`truncate mb_artists cascade`);
      const [seedX, seedY] = await db.insert(mbArtists).values([{ mbid: x, name: "X", nameNorm: "x" }, { mbid: y, name: "Y", nameNorm: "y" }]).returning();

      const [a, b] = await Promise.all([
        getSimilarArtists({ db, listenbrainz, now }, [seedX!]),
        getSimilarArtists({ db, listenbrainz, now }, [seedY!]),
      ]);

      expect(a.get(x)!.map((s) => s.mbid)).toEqual([y]);
      expect(b.get(y)!.map((s) => s.mbid)).toEqual([x]);
    }
  });

  it("agree on listener counts when two requests refresh them in opposite order", async () => {
    const c = clients();
    await getArtistsByMbid(c.deps(now), [NUBYA_GARCIA, JUNGLE]);

    const [a, b] = await Promise.all([
      getListeners(c.deps(now), [NUBYA_GARCIA, JUNGLE]),
      getListeners(c.deps(now), [JUNGLE, NUBYA_GARCIA]),
    ]);

    expect(a).toEqual(b);
  });
});

describe("getListeners", () => {
  it("keeps fresh counts and gives null for the rest when ListenBrainz fails, storing nothing for them", async () => {
    const c = clients();
    await getArtistsByMbid(c.deps(now), [NUBYA_GARCIA, JUNGLE]);
    await getListeners(c.deps(now), [NUBYA_GARCIA]);
    const fresh = (await getListeners(c.deps(now), [NUBYA_GARCIA])).get(NUBYA_GARCIA);
    const down = {
      ...c.deps(later(1)),
      listenbrainz: { getSimilar: async () => new Map(), getPopularity: async () => Promise.reject(new Error("ListenBrainz down")) },
    };

    const listeners = await getListeners(down, [NUBYA_GARCIA, JUNGLE]);

    expect(listeners).toEqual(new Map([[NUBYA_GARCIA, fresh], [JUNGLE, null]]));
    const [jungle] = await db.select().from(mbArtists).where(eq(mbArtists.mbid, JUNGLE));
    expect(jungle!.listenersFetchedAt).toBeNull();
  });

  it("gets stale counts in one ListenBrainz call and keeps them for 30 days", async () => {
    const c = clients();
    await getArtistsByMbid(c.deps(now), [NUBYA_GARCIA, JUNGLE]);

    const listeners = await getListeners(c.deps(now), [NUBYA_GARCIA, JUNGLE]);
    await getListeners(c.deps(later(29)), [NUBYA_GARCIA, JUNGLE]);

    expect(listeners).toEqual(new Map([[NUBYA_GARCIA, 3100], [JUNGLE, 12581]]));
    expect(c.popularity).toHaveLength(1);
  });

  it("stores null for an artist ListenBrainz has no count for, and doesn't ask again", async () => {
    const c = clients();
    await getArtistsByMbid(c.deps(now), [UTADA]);

    expect(await getListeners(c.deps(now), [UTADA])).toEqual(new Map([[UTADA, null]]));
    await getListeners(c.deps(later(1)), [UTADA]);

    expect(c.popularity).toHaveLength(1);
  });
});
