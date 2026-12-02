import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { blindTestItems, blindTests } from "../db/schema";
import type { ItunesSong } from "../itunes/schemas";
import {
  BlindTestNotFoundError,
  BlindTestRatedError,
  NotEnoughSongsError,
  createBlindTest,
  getBlindTestStats,
  getPopularityStats,
  rateBlindTest,
} from "./blind-tests";
import { SeedNotFoundError } from "./recommendations";

const db = getDb();
const now = new Date("2026-11-09T12:00:00Z");

// Readable fake MBIDs: id(1) = 00000000-0000-4000-8000-000000000001
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Two psychedelic seeds with four similar artists between them. Both seeds are also tagged
// "british", which isn't a genre, and comes first. The "psychedelic rock" chart also lists a seed
// and a recommended artist, which must not end up in the control group
const artists: Record<number, { name: string; tags?: string[]; similar?: [number, number][] }> = {
  1: { name: "Tame Impala", tags: ["british", "psychedelic rock", "indie"], similar: [[3, 0.9], [4, 0.8], [5, 0.7]] },
  2: { name: "Kokoroko", tags: ["british", "psychedelic rock", "afrobeat"], similar: [[3, 0.6], [6, 0.5]] },
  3: { name: "Pond" },
  4: { name: "GUM" },
  5: { name: "Temples" },
  6: { name: "Ezra Collective" },
  7: { name: "Oasis" },
  8: { name: "Blur" },
  9: { name: "Pulp" },
  10: { name: "Suede" },
};
const chart = [1, 3, 7, 8, 9, 10];
const RECOMMENDED = ["Pond", "GUM", "Temples", "Ezra Collective"];
const CONTROL = ["Oasis", "Blur", "Pulp", "Suede"];

// Fake MusicBrainz, ListenBrainz and iTunes answering from `artists`; each call is recorded. The
// iTunes artist ID is the fake artist's number, and every artist has one song with a preview
// unless listed in noPreview
function fakeClients({ noPreview = [] as string[] } = {}) {
  const calls: string[] = [];
  const of = (mbid: string) => Object.entries(artists).find(([n]) => id(Number(n)) === mbid);
  const song = (n: number): ItunesSong => ({
    id: 1000 + n,
    name: `${artists[n]!.name} Hit`,
    artist: artists[n]!.name,
    artistId: n,
    album: null,
    previewUrl: `https://audio.example/${n}.m4a`,
    artworkUrl: null,
  });
  return {
    calls,
    musicbrainz: {
      getArtists: async (mbids: string[]) =>
        new Map(
          mbids.flatMap((m) => {
            const found = of(m);
            return found ? [[m, { mbid: m, name: found[1].name, disambiguation: null, score: 100, tags: found[1].tags ?? [] }] as const] : [];
          }),
        ),
      getAppleMusicArtistId: async (mbid: string) => (of(mbid) ? Number(of(mbid)![0]) : null),
      searchByTag: async (tag: string) => {
        calls.push(`tag ${tag}`);
        return chart.map((n) => ({ mbid: id(n), name: artists[n]!.name, disambiguation: null, score: 100, tags: ["psychedelic rock"] }));
      },
    },
    listenbrainz: {
      getSimilar: async (mbids: string[]) =>
        new Map(
          mbids.map((m) => [
            m,
            (artists[Number(of(m)?.[0])]?.similar ?? []).map(([n, score]) => ({ mbid: id(n), name: artists[n]!.name, disambiguation: null, score })),
          ]),
        ),
      getPopularity: async (mbids: string[]) => new Map(mbids.map((m) => [m, { listeners: 1000, listens: 1 }])),
    },
    itunes: {
      searchArtists: async () => [],
      lookupSongs: async (ids: number[]) => ids.filter((n) => !noPreview.includes(artists[n]!.name)).map(song),
    },
  };
}

const deps = (options?: Parameters<typeof fakeClients>[0]) => ({ db, now, random: () => 0.3, ...fakeClients(options) });
const seeds = [id(1), id(2)];

beforeEach(async () => {
  await db.execute(sql`truncate mb_artists, mb_tag_charts, visitors, rate_limits restart identity cascade`);
});

describe("createBlindTest", () => {
  it("stores a round of three songs and returns only what's needed to play them", async () => {
    const visitorId = randomUUID();
    const round = await createBlindTest(deps(), { visitorId, seeds });

    expect(round.songs).toHaveLength(3);
    expect(round.songs.map((s) => s.position)).toEqual([0, 1, 2]);
    for (const song of round.songs) expect(Object.keys(song).sort()).toEqual(["position", "previewUrl"]);

    const [test] = await db.select().from(blindTests).where(eq(blindTests.id, round.id));
    // v3 rounds start their own numbers on /stats (decision 5 in docs/plans/replace-lastfm.md)
    expect(test).toMatchObject({ visitorId, seeds, algoVersion: "v3", ratedAt: null });
  });

  it("mixes one or two recommended songs with control songs from the seeds' shared genre", async () => {
    const round = await createBlindTest(deps(), { visitorId: randomUUID(), seeds });
    const items = await db.select().from(blindTestItems).where(eq(blindTestItems.testId, round.id));

    const recommended = items.filter((i) => i.isRecommended).map((i) => i.artist);
    const control = items.filter((i) => !i.isRecommended).map((i) => i.artist);
    expect(recommended.length).toBeGreaterThanOrEqual(1);
    expect(recommended.length).toBeLessThanOrEqual(2);
    for (const artist of recommended) expect(RECOMMENDED).toContain(artist);
    // A seed and a recommended artist are on the chart too, but never in the control group
    for (const artist of control) expect(CONTROL).toContain(artist);
  });

  // "british" is shared by both seeds and comes first, but would make the control British artists
  // of any genre
  it("takes the control genre only from MusicBrainz's genre list", async () => {
    const round = await createBlindTest(deps(), { visitorId: randomUUID(), seeds });

    const [test] = await db.select().from(blindTests).where(eq(blindTests.id, round.id));
    expect(test!.controlTag).toBe("psychedelic rock");
  });

  it("asks MusicBrainz for the genre chart once, then reuses it for later rounds", async () => {
    const clients = deps();
    await createBlindTest(clients, { visitorId: randomUUID(), seeds });
    await createBlindTest(clients, { visitorId: randomUUID(), seeds });

    expect(clients.calls).toEqual(["tag psychedelic rock"]);
  });

  it("stores the slider setting the round was played with, balanced unless told otherwise", async () => {
    const plain = await createBlindTest(deps(), { visitorId: randomUUID(), seeds });
    const obscure = await createBlindTest(deps(), { visitorId: randomUUID(), seeds, popularity: "obscure" });

    const [plainRow] = await db.select().from(blindTests).where(eq(blindTests.id, plain.id));
    const [obscureRow] = await db.select().from(blindTests).where(eq(blindTests.id, obscure.id));
    expect(plainRow?.popularity).toBe("balanced");
    expect(obscureRow?.popularity).toBe("obscure");
  });

  it("fails clearly when there aren't enough songs with previews", async () => {
    await expect(createBlindTest(deps({ noPreview: RECOMMENDED }), { visitorId: randomUUID(), seeds })).rejects.toBeInstanceOf(
      NotEnoughSongsError,
    );
  });

  it("fails clearly when the control genre's artists have no previews", async () => {
    await expect(createBlindTest(deps({ noPreview: CONTROL }), { visitorId: randomUUID(), seeds })).rejects.toBeInstanceOf(
      NotEnoughSongsError,
    );
  });

  it("says which seed MusicBrainz doesn't know", async () => {
    await expect(createBlindTest(deps(), { visitorId: randomUUID(), seeds: [id(99)] })).rejects.toBeInstanceOf(SeedNotFoundError);
  });
});

describe("rateBlindTest", () => {
  it("stores the ratings and reveals which songs were recommended", async () => {
    const visitorId = randomUUID();
    const round = await createBlindTest(deps(), { visitorId, seeds });

    const reveal = await rateBlindTest({ db, now }, { visitorId, testId: round.id, ratings: [5, 3, 1] });

    expect(reveal.map((r) => r.rating)).toEqual([5, 3, 1]);
    expect(reveal.every((r) => typeof r.isRecommended === "boolean" && r.artist && r.title)).toBe(true);
    const [test] = await db.select().from(blindTests).where(eq(blindTests.id, round.id));
    expect(test!.ratedAt).toEqual(now);
  });

  // Rating twice would let one round count double
  it("refuses a second rating of the same round", async () => {
    const visitorId = randomUUID();
    const round = await createBlindTest(deps(), { visitorId, seeds });
    await rateBlindTest({ db, now }, { visitorId, testId: round.id, ratings: [5, 3, 1] });
    await expect(rateBlindTest({ db, now }, { visitorId, testId: round.id, ratings: [1, 1, 1] })).rejects.toBeInstanceOf(
      BlindTestRatedError,
    );
  });

  // A round belongs to the visitor who started it; others get "not found", not "forbidden"
  it("refuses another visitor's round", async () => {
    const round = await createBlindTest(deps(), { visitorId: randomUUID(), seeds });
    await expect(
      rateBlindTest({ db, now }, { visitorId: randomUUID(), testId: round.id, ratings: [5, 3, 1] }),
    ).rejects.toBeInstanceOf(BlindTestNotFoundError);
  });
});

describe("getBlindTestStats", () => {
  it("counts only rated rounds", async () => {
    const visitorId = randomUUID();
    const rated = await createBlindTest(deps(), { visitorId, seeds });
    await createBlindTest(deps(), { visitorId, seeds });
    const reveal = await rateBlindTest({ db, now }, { visitorId, testId: rated.id, ratings: [5, 4, 2] });

    const [stats] = await getBlindTestStats(db);
    expect(stats).toMatchObject({ algoVersion: "v3", visitors: 1, ratings: 3 });
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const rec = reveal.filter((r) => r.isRecommended).map((r) => r.rating!);
    const ctl = reveal.filter((r) => !r.isRecommended).map((r) => r.rating!);
    expect(stats!.difference).toBeCloseTo(mean(rec) - mean(ctl), 6);
  });

  // The version's number is about the plain ranking; slider rounds are compared separately
  it("leaves rounds played off the middle of the slider out of the version's stats", async () => {
    const balanced = randomUUID();
    const first = await createBlindTest(deps(), { visitorId: balanced, seeds });
    await rateBlindTest({ db, now }, { visitorId: balanced, testId: first.id, ratings: [5, 4, 2] });
    const obscure = randomUUID();
    const second = await createBlindTest(deps(), { visitorId: obscure, seeds, popularity: "obscure" });
    await rateBlindTest({ db, now }, { visitorId: obscure, testId: second.id, ratings: [1, 1, 1] });

    const [stats] = await getBlindTestStats(db);
    expect(stats).toMatchObject({ algoVersion: "v3", visitors: 1, ratings: 3 });
  });

  it("compares the slider's settings for the current algorithm version", async () => {
    const play = async (popularity: "obscure" | "balanced" | "mainstream", ratings: number[]) => {
      const visitorId = randomUUID();
      const round = await createBlindTest(deps(), { visitorId, seeds, popularity });
      await rateBlindTest({ db, now }, { visitorId, testId: round.id, ratings });
      return round.id;
    };
    await play("mainstream", [5, 5, 5]);
    await play("balanced", [4, 4, 4]);
    await play("balanced", [2, 2, 2]);
    // An older version's rounds don't belong in this comparison
    const old = await play("obscure", [1, 1, 1]);
    await db.update(blindTests).set({ algoVersion: "v1" }).where(eq(blindTests.id, old));

    const stats = await getPopularityStats(db);

    expect(stats.map((s) => [s.popularity, s.visitors, s.recommendedMean])).toEqual([
      ["balanced", 2, 3],
      ["mainstream", 1, 5],
    ]);
  });
});
