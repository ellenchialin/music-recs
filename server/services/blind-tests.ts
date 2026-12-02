import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { blindTestItems, blindTests, visitors } from "../db/schema";
import type { ItunesClient } from "../itunes/client";
import type { ListenbrainzClient } from "../listenbrainz/client";
import type { MusicbrainzClient } from "../musicbrainz/client";
import { getArtistsByMbid } from "../cache/artists";
import { getArtistSongs } from "../cache/artist-songs";
import { getGenreChart } from "../cache/genre-charts";
import { normalizeArtistName } from "../../shared/utils/normalize-artist-name";
import { computeGroupStats, computeStats, pickRound, pickTopTag, type Song } from "../utils/blind-test";
import { ALGO_VERSION } from "../utils/recommend/recommend";
import { DEFAULT_POPULARITY, POPULARITY_SETTINGS, type Popularity } from "../../shared/types/popularity";
import type { PopularityStats, VersionStats } from "../../shared/types/stats";
import { getRecommendations } from "./recommendations";

// A blind-test round: recommended songs mixed with same-genre control songs, played without names.
// Which songs were recommended stays on the server until the round is rated. Built on v3: seeds
// are MBIDs, and the control songs come from MusicBrainz's artists for the seeds' shared genre

type Deps = {
  db: Db;
  musicbrainz: Pick<MusicbrainzClient, "getArtists" | "getAppleMusicArtistId" | "searchByTag">;
  listenbrainz: Pick<ListenbrainzClient, "getSimilar" | "getPopularity">;
  itunes: Pick<ItunesClient, "searchArtists" | "lookupSongs">;
  now: Date;
  random?: () => number;
};

export class NotEnoughSongsError extends Error {
  constructor() {
    super("Not enough songs with previews for a blind test");
    this.name = "NotEnoughSongsError";
  }
}
export class BlindTestNotFoundError extends Error {
  constructor() {
    super("Blind test not found");
    this.name = "BlindTestNotFoundError";
  }
}
export class BlindTestRatedError extends Error {
  constructor() {
    super("Blind test already rated");
    this.name = "BlindTestRatedError";
  }
}

// Control candidates to look up: their songs come in one iTunes request per store, but each may
// cost a MusicBrainz link request, so keep it small
const CONTROL_CANDIDATES = 6;

export async function createBlindTest(
  deps: Deps,
  { visitorId, seeds, popularity }: { visitorId: string; seeds: string[]; popularity?: Popularity },
): Promise<{ id: string; songs: { position: number; previewUrl: string }[] }> {
  const random = deps.random ?? Math.random;
  const result = await getRecommendations(deps, { seeds, popularity, previews: "wait" });
  const seedMbids = [...new Set(seeds.map((m) => m.toLowerCase()))];

  const recommended: Song[] = result.recommendations.flatMap((r) =>
    r.preview.status === "available" && r.track ? [{ artist: r.artist, title: r.track.title, previewUrl: r.preview.url }] : [],
  );

  // Usually cached by getRecommendations. If that list fell back to stored seeds (MusicBrainz busy),
  // this asks again, and a failure stops the round rather than picking a genre from missing tags
  const seedArtists = await getArtistsByMbid(deps, seedMbids);
  const controlTag = pickTopTag(seedMbids.map((m) => seedArtists.get(m)?.tags ?? []));
  if (!controlTag) throw new NotEnoughSongsError();

  // By MBID and by name, as v2 did: another MusicBrainz artist called Nirvana, without an Apple
  // Music link, is found by iTunes' name search, which gives the famous one: the seed
  const takenMbids = new Set([...seedMbids, ...result.recommendations.flatMap((r) => (r.mbid ? [r.mbid] : []))]);
  const takenNames = new Set(
    [...[...seedArtists.values()].map((a) => a.name), ...result.recommendations.map((r) => r.artist)].map(normalizeArtistName),
  );
  const chart = (await getGenreChart(deps, controlTag)).filter((a) => !takenMbids.has(a.mbid) && !takenNames.has(normalizeArtistName(a.name)));
  const candidates: typeof chart = [];
  while (candidates.length < CONTROL_CANDIDATES && chart.length) {
    candidates.push(chart.splice(Math.floor(random() * chart.length), 1)[0]!);
  }
  const songs = await getArtistSongs(deps, candidates).catch(() => new Map<string, never>());
  const control = candidates.flatMap((a): Song[] => {
    const song = songs.get(a.mbid);
    return song?.title && song.previewUrl ? [{ artist: a.name, title: song.title, previewUrl: song.previewUrl }] : [];
  });

  const round = pickRound({ recommended, control, random });
  if (!round) throw new NotEnoughSongsError();

  const id = await deps.db.transaction(async (tx) => {
    await tx.insert(visitors).values({ id: visitorId }).onConflictDoNothing();
    const [test] = await tx
      .insert(blindTests)
      .values({
        visitorId,
        // MBIDs from v3 on (v2 rounds hold names); only for looking into a round later
        seeds: seedMbids,
        algoVersion: result.algoVersion,
        popularity: result.popularity,
        controlTag,
        createdAt: deps.now,
      })
      .returning({ id: blindTests.id });
    await tx.insert(blindTestItems).values(round.map((song, position) => ({ testId: test!.id, position, ...song })));
    return test!.id;
  });

  return { id, songs: round.map((song, position) => ({ position, previewUrl: song.previewUrl })) };
}

export async function rateBlindTest(
  { db, now }: { db: Db; now: Date },
  { visitorId, testId, ratings }: { visitorId: string; testId: string; ratings: number[] },
) {
  return db.transaction(async (tx) => {
    // Claim the round in one conditional update, so two concurrent submissions can't both count
    const [claimed] = await tx
      .update(blindTests)
      .set({ ratedAt: now })
      .where(and(eq(blindTests.id, testId), eq(blindTests.visitorId, visitorId), isNull(blindTests.ratedAt)))
      .returning({ id: blindTests.id });
    if (!claimed) {
      const [exists] = await tx
        .select({ id: blindTests.id })
        .from(blindTests)
        .where(and(eq(blindTests.id, testId), eq(blindTests.visitorId, visitorId)));
      throw exists ? new BlindTestRatedError() : new BlindTestNotFoundError();
    }

    for (const [position, rating] of ratings.entries()) {
      await tx
        .update(blindTestItems)
        .set({ rating })
        .where(and(eq(blindTestItems.testId, testId), eq(blindTestItems.position, position)));
    }

    return tx
      .select({
        position: blindTestItems.position,
        artist: blindTestItems.artist,
        title: blindTestItems.title,
        isRecommended: blindTestItems.isRecommended,
        rating: blindTestItems.rating,
      })
      .from(blindTestItems)
      .where(eq(blindTestItems.testId, testId))
      .orderBy(asc(blindTestItems.position));
  });
}

export async function getBlindTestStats(db: Db): Promise<VersionStats[]> {
  const rows = await db
    .select({
      visitorId: blindTests.visitorId,
      algoVersion: blindTests.algoVersion,
      isRecommended: blindTestItems.isRecommended,
      rating: blindTestItems.rating,
    })
    .from(blindTestItems)
    .innerJoin(blindTests, eq(blindTestItems.testId, blindTests.id))
    // A version's stats are about its plain ranking; slider rounds are compared separately
    .where(and(isNotNull(blindTests.ratedAt), isNotNull(blindTestItems.rating), eq(blindTests.popularity, DEFAULT_POPULARITY)));
  return computeStats(rows.map((r) => ({ ...r, rating: r.rating! })));
}

// The current algorithm version's rated rounds per slider setting, in slider order. v3 since the
// Taste Check moved to MusicBrainz and ListenBrainz
export async function getPopularityStats(db: Db): Promise<PopularityStats[]> {
  const rows = await db
    .select({
      visitorId: blindTests.visitorId,
      group: blindTests.popularity,
      isRecommended: blindTestItems.isRecommended,
      rating: blindTestItems.rating,
    })
    .from(blindTestItems)
    .innerJoin(blindTests, eq(blindTestItems.testId, blindTests.id))
    .where(and(isNotNull(blindTests.ratedAt), isNotNull(blindTestItems.rating), eq(blindTests.algoVersion, ALGO_VERSION)));
  return computeGroupStats(rows.map((r) => ({ ...r, rating: r.rating! })), POPULARITY_SETTINGS).map(({ group, ...stats }) => ({
    popularity: group as Popularity,
    ...stats,
  }));
}
