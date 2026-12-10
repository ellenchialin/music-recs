import { inArray } from "drizzle-orm";
import { getListeners, getSimilarArtists, getStoredArtists, getArtistsByMbid } from "../cache/artists";
import { getArtistSongs, getCachedArtistSong, type ArtistSong } from "../cache/artist-songs";
import { requestArtistWarm } from "../cache/warm-requests";
import type { Db } from "../db/client";
import { mbArtists } from "../db/schema";
import type { ItunesClient } from "../itunes/client";
import type { ListenbrainzClient } from "../listenbrainz/client";
import type { MusicbrainzClient } from "../musicbrainz/client";
import { isFresh } from "../utils/is-fresh";
import { mapLimit } from "../utils/map-limit";
import { POPULARITY_POOL, rerankByPopularity } from "../utils/recommend/popularity";
import { RECOMMENDATION_LIMIT, recommend } from "../utils/recommend/recommend";
import type { SeedSimilarity } from "../utils/recommend/types";
import { validMbids } from "../../shared/utils/mbid-batches";
import { normalizeArtistName } from "../../shared/utils/normalize-artist-name";
import { DEFAULT_POPULARITY, type Popularity } from "../../shared/types/popularity";
import type { CardPreview, RecommendationCard, RecommendationsResult } from "../../shared/types/recommendations";

export class SeedNotFoundError extends Error {
  constructor(readonly seed: string) {
    super(`Artist not found: ${seed}`);
    this.name = "SeedNotFoundError";
  }
}

// Seeds → similar lists → recommend() → a song for each card, over MusicBrainz, ListenBrainz and
// iTunes, with every artist identified by MBID. This layer wires things together and handles
// errors; the rules live in recommend()

type Deps = {
  db: Db;
  musicbrainz: Pick<MusicbrainzClient, "getArtists" | "getAppleMusicArtistId">;
  listenbrainz: Pick<ListenbrainzClient, "getSimilar" | "getPopularity">;
  itunes: Pick<ItunesClient, "searchArtists" | "lookupSongs">;
  now: Date;
};

// iTunes allows about 20 requests a minute
const CONCURRENCY = 3;

export async function getRecommendations(
  deps: Deps,
  input: { seeds: string[]; exclude?: string[]; previews?: "wait" | "cached"; popularity?: Popularity },
): Promise<RecommendationsResult> {
  // The same MBID twice would otherwise count double
  const seedMbids = [...new Set(input.seeds.map((m) => m.toLowerCase()))];
  const found = await getArtistsByMbid(deps, seedMbids).catch(async (err: unknown) => {
    // MusicBrainz busy (503, one request a second per IP, shared on Vercel) or unreachable: a seed
    // from type-ahead or a similar list is stored by name already, and the list comes from
    // ListenBrainz. Only its tags may be missing, so the worker looks them up later. A seed we
    // never stored still fails
    const stored = await getStoredArtists(deps, seedMbids);
    if (!seedMbids.every((m) => stored.has(m))) throw err;
    await requestArtistWarm(deps.db, seedMbids.filter((m) => !isFresh(stored.get(m)!.infoFetchedAt, deps.now)), deps.now);
    return stored;
  });
  const missing = seedMbids.find((m) => !found.has(m));
  if (missing) throw new SeedNotFoundError(missing);
  const seedArtists = seedMbids.map((m) => found.get(m)!);

  const lists = await getSimilarArtists(deps, seedArtists);
  const seeds = seedArtists.map(
    (artist): SeedSimilarity => ({
      seed: artist.name,
      seedMbid: artist.mbid,
      weight: 1,
      similar: (lists.get(artist.mbid) ?? []).map((s) => ({
        name: s.name,
        nameNorm: normalizeArtistName(s.name),
        mbid: s.mbid,
        key: s.mbid,
        match: s.match,
      })),
    }),
  );

  const exclude = (input.exclude ?? []).map((m) => ({ key: m.toLowerCase(), mbid: m.toLowerCase() }));
  const popularity = input.popularity ?? DEFAULT_POPULARITY;
  const ranked = recommend({
    seeds,
    exclude,
    limit: popularity === "balanced" ? RECOMMENDATION_LIMIT : POPULARITY_POOL,
  });
  // Every candidate has an MBID here: they come from ListenBrainz lists
  const artists =
    popularity === "balanced"
      ? ranked.artists
      : rerankByPopularity(ranked.artists, await getListeners(deps, ranked.artists.map((a) => a.mbid!)), popularity).slice(
          0,
          RECOMMENDATION_LIMIT,
        );

  const previews =
    input.previews === "cached" ? null : await getPreviews(deps, artists.map((a) => a.mbid!));
  const recommendations = await mapLimit(artists, CONCURRENCY, async (candidate): Promise<RecommendationCard> => {
    const mbid = candidate.mbid!;
    const base = { artist: candidate.name, mbid, score: candidate.score, sources: candidate.sources };
    if (previews) return { ...base, ...previews.get(mbid)! };
    const cached = await getCachedArtistSong(deps, mbid);
    return { ...base, ...(cached ? toCardPreview(cached) : { track: null, preview: { status: "pending" } }) };
  });

  return { algoVersion: ranked.algoVersion, popularity, seeds: seedArtists.map((s) => s.name), recommendations };
}

// Records' songs and previews, a batch at a time so iTunes gets one lookup per store. Only artists
// already in mb_artists (they came from a similar list): an MBID we don't know gets "unavailable"
// without any external call. A record whose lookup failed gets "error" (not cached, so the next
// request retries) without failing the others
export async function getPreviews(deps: Deps, mbids: string[]): Promise<Map<string, CardPreview>> {
  const valid = validMbids(mbids);
  const known = valid.length
    ? await deps.db.select({ mbid: mbArtists.mbid, name: mbArtists.name }).from(mbArtists).where(inArray(mbArtists.mbid, valid))
    : [];
  const songs = await getArtistSongs(deps, known).catch(() => new Map<string, ArtistSong>());
  const isKnown = new Set(known.map((a) => a.mbid));
  return new Map(
    mbids.map((mbid): [string, CardPreview] => {
      if (!isKnown.has(mbid)) return [mbid, { track: null, preview: { status: "unavailable" } }];
      const song = songs.get(mbid);
      return [mbid, song ? toCardPreview(song) : { track: null, preview: { status: "error" } }];
    }),
  );
}

export type PreviewEvent = ({ type: "preview"; mbid: string } & CardPreview) | { type: "done" };

// The records nearest the one on screen, looked up before the rest of the page
const FIRST_BATCH = 3;

// A page's pending previews in one request.
// mbids: nearest record first. Two batches: the first few arrive without waiting on the whole page,
// and the page still costs at most two iTunes lookups per store. signal: the visitor left
export async function streamPreviews(
  deps: Deps,
  mbids: string[],
  emit: (event: PreviewEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  for (const batch of [mbids.slice(0, FIRST_BATCH), mbids.slice(FIRST_BATCH)]) {
    if (batch.length === 0 || signal?.aborted) continue;
    const previews = await getPreviews(deps, batch);
    for (const mbid of batch) {
      if (signal?.aborted) return;
      emit({ type: "preview", mbid, ...previews.get(mbid)! });
    }
  }
  if (!signal?.aborted) emit({ type: "done" });
}

function toCardPreview(song: ArtistSong): CardPreview {
  return {
    track: song.title ? { title: song.title, artworkUrl: song.artworkUrl } : null,
    preview: song.previewUrl ? { status: "available", url: song.previewUrl } : { status: "unavailable" },
  };
}
