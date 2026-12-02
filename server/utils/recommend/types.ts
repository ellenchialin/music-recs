// Plain data for the algorithm. It never touches the database or APIs; the caller loads and maps the cache

export type SeedSimilarity = {
  seed: string;
  // Used to exclude the seed when it appears under another name
  seedMbid: string | null;
  // 1 for seeds the user picked
  weight: number;
  similar: SimilarArtistInput[];
};

export type SimilarArtistInput = {
  name: string;
  nameNorm: string;
  mbid: string | null;
  // Identity for merging, excluding and listener counts: the MBID (two artists can share a name).
  // Without one, nameNorm stands in
  key?: string;
  // Similarity, 0–1
  match: number;
};

export type Candidate = {
  name: string;
  nameNorm: string;
  mbid: string | null;
  key?: string;
  // Sum of rank scores across seeds (see merge-candidates.ts)
  score: number;
  // Seeds this artist came from, in seed order
  sources: string[];
};

// Artists to leave out: the seeds and, when exploring, artists already shown
export type ExcludedArtist = {
  // Compared with each candidate's key (see keyOf)
  key: string;
  mbid: string | null;
};

export function keyOf(artist: { key?: string; nameNorm: string }): string {
  return artist.key ?? artist.nameNorm;
}
