import { inArray } from "drizzle-orm";
import { getArtistsByMbid, getListeners, getSimilarArtists, type MbArtist } from "../cache/artists";
import { getArtistSongs, getCachedArtistSong, type ArtistSong } from "../cache/artist-songs";
import type { Db } from "../db/client";
import { mbArtists } from "../db/schema";
import type { ItunesClient } from "../itunes/client";
import type { ListenbrainzClient } from "../listenbrainz/client";
import type { MusicbrainzClient } from "../musicbrainz/client";
import { mapLimit } from "../utils/map-limit";
import { POPULARITY_POOL, rerankByPopularity } from "../utils/recommend/popularity";
import { ALGO_VERSION_V3, RECOMMENDATION_LIMIT, recommend } from "../utils/recommend/recommend";
import type { SeedSimilarity } from "../utils/recommend/types";
import { validMbids } from "../../shared/utils/mbid-batches";
import { normalizeArtistName } from "../../shared/utils/normalize-artist-name";
import { DEFAULT_POPULARITY, type Popularity } from "../../shared/types/popularity";
import type { CardPreview, RecommendationCard, RecommendationsResult } from "../../shared/types/recommendations";
import { SeedNotFoundError } from "./recommendations";

// v3: the same pipeline as getRecommendations, over MusicBrainz, ListenBrainz and iTunes, with
// every artist identified by MBID. Seeds and exclusions arrive as MBIDs (phase 5 has the page send
// them); until then the routes still call v2

type Deps = {
  db: Db;
  musicbrainz: Pick<MusicbrainzClient, "getArtists" | "getAppleMusicArtistId">;
  listenbrainz: Pick<ListenbrainzClient, "getSimilar" | "getPopularity">;
  itunes: Pick<ItunesClient, "searchArtists" | "lookupSongs">;
  now: Date;
};

// iTunes allows about 20 requests a minute; as in v2
const CONCURRENCY = 3;

export async function getRecommendationsV3(
  deps: Deps,
  input: { seeds: string[]; exclude?: string[]; previews?: "wait" | "cached"; popularity?: Popularity },
): Promise<RecommendationsResult> {
  // The same MBID twice would otherwise count double
  const seedMbids = [...new Set(input.seeds.map((m) => m.toLowerCase()))];
  const found = await getArtistsByMbid(deps, seedMbids);
  const missing = seedMbids.find((m) => !found.has(m));
  // No suggestions: a seed MBID comes from type-ahead, so an unknown one isn't a typo to correct
  if (missing) throw new SeedNotFoundError(missing, []);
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
    algoVersion: ALGO_VERSION_V3,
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
    input.previews === "cached" ? null : await getPreviewsV3(deps, artists.map((a) => a.mbid!));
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
export async function getPreviewsV3(deps: Deps, mbids: string[]): Promise<Map<string, CardPreview>> {
  const valid = validMbids(mbids);
  const known = valid.length
    ? await deps.db.select({ mbid: mbArtists.mbid, name: mbArtists.name }).from(mbArtists).where(inArray(mbArtists.mbid, valid))
    : [];
  const info = await tagsOrNone(deps, known.map((a) => a.mbid));
  const songs = await getArtistSongs(
    deps,
    known.map((a) => ({ ...a, tags: info.get(a.mbid)?.tags ?? [] })),
  ).catch(() => new Map<string, ArtistSong>());
  const isKnown = new Set(known.map((a) => a.mbid));
  return new Map(
    mbids.map((mbid): [string, CardPreview] => {
      if (!isKnown.has(mbid)) return [mbid, { track: null, preview: { status: "unavailable" } }];
      const song = songs.get(mbid);
      return [mbid, song ? toCardPreview(song) : { track: null, preview: { status: "error" } }];
    }),
  );
}

export type PreviewEventV3 = ({ type: "preview"; mbid: string } & CardPreview) | { type: "done" };

// The records nearest the one on screen, looked up before the rest of the page
const FIRST_BATCH = 3;

// A page's pending previews in one request (see streamPreviews in recommendations.ts for why one).
// mbids: nearest record first. Two batches: the first few arrive without waiting on the whole page,
// and the page still costs at most two iTunes lookups per store. signal: the visitor left
export async function streamPreviewsV3(
  deps: Deps,
  mbids: string[],
  emit: (event: PreviewEventV3) => void,
  signal?: AbortSignal,
): Promise<void> {
  for (const batch of [mbids.slice(0, FIRST_BATCH), mbids.slice(FIRST_BATCH)]) {
    if (batch.length === 0 || signal?.aborted) continue;
    const previews = await getPreviewsV3(deps, batch);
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

// Tags only help choose among same-name iTunes artists when there's no Apple Music link; one
// batched MusicBrainz request for the whole list (cached 30 days), and the list goes on without it
async function tagsOrNone(deps: Deps, mbids: string[]): Promise<Map<string, MbArtist>> {
  return getArtistsByMbid(deps, mbids).catch(() => new Map());
}
