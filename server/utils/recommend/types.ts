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
  // Identity for merging, excluding and listener counts. v3 sets the MBID (two artists can share a
  // name); v2 leaves it out and uses nameNorm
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
  // Compared with each candidate's key (nameNorm in v2)
  key: string;
  mbid: string | null;
};

export function keyOf(artist: { key?: string; nameNorm: string }): string {
  return artist.key ?? artist.nameNorm;
}
