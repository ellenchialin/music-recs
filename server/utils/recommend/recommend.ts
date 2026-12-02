import { normalizeArtistName } from "../../../shared/utils/normalize-artist-name";
import { excludeArtists } from "./exclude-artists";
import { mergeCandidates } from "./merge-candidates";
import type { Candidate, ExcludedArtist, SeedSimilarity } from "./types";

// Bump whenever the ranking rules change: blind-test ratings are stored with the version.
// v1: summed match. v2: summed rank scores (Reciprocal Rank Fusion).
// The popularity slider didn't bump it: "balanced" is exactly v2, and rounds store their setting
export const ALGO_VERSION = "v2";
// v3: the same ranking over MusicBrainz/ListenBrainz data keyed by MBID. A new version because the
// similar lists come from a different source, so ratings shouldn't pool with v2's
export const ALGO_VERSION_V3 = "v3";

// How many records a list shows
export const RECOMMENDATION_LIMIT = 10;

// Merge → exclude → take the top N
export function recommend({
  seeds,
  exclude = [],
  limit = RECOMMENDATION_LIMIT,
  algoVersion = ALGO_VERSION,
}: {
  seeds: SeedSimilarity[];
  // When exploring: the original seeds and artists shown on earlier levels
  exclude?: ExcludedArtist[];
  limit?: number;
  algoVersion?: string;
}): { algoVersion: string; artists: Candidate[] } {
  const seedsAsExcluded = seeds.map((s) => ({ key: normalizeArtistName(s.seed), mbid: s.seedMbid }));

  const candidates = excludeArtists(mergeCandidates(seeds), [...seedsAsExcluded, ...exclude]);

  // Exclude before slicing so the list is still full
  return { algoVersion, artists: candidates.slice(0, limit) };
}
