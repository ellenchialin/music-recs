import { normalizeArtistName } from "../../../shared/utils/normalize-artist-name";
import { excludeArtists } from "./exclude-artists";
import { mergeCandidates } from "./merge-candidates";
import type { Candidate, ExcludedArtist, SeedSimilarity } from "./types";

// Bump whenever the ranking rules or their data change: blind-test ratings are stored with the
// version. v1: summed match. v2: summed rank scores (Reciprocal Rank Fusion) on Last.fm data; the
// popularity slider didn't bump it, since rounds store their setting. v3: the same ranking on
// MusicBrainz and ListenBrainz data keyed by MBID; a new source, so ratings don't pool with v2's
export const ALGO_VERSION = "v3";

// How many records a list shows
export const RECOMMENDATION_LIMIT = 10;

// Merge → exclude → take the top N
export function recommend({
  seeds,
  exclude = [],
  limit = RECOMMENDATION_LIMIT,
}: {
  seeds: SeedSimilarity[];
  // When exploring: the original seeds and artists shown on earlier levels
  exclude?: ExcludedArtist[];
  limit?: number;
}): { algoVersion: string; artists: Candidate[] } {
  const seedsAsExcluded = seeds.map((s) => ({ key: normalizeArtistName(s.seed), mbid: s.seedMbid }));

  const candidates = excludeArtists(mergeCandidates(seeds), [...seedsAsExcluded, ...exclude]);

  // Exclude before slicing so the list is still full
  return { algoVersion: ALGO_VERSION, artists: candidates.slice(0, limit) };
}
