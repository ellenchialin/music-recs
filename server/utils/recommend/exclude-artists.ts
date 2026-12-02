import { keyOf, type Candidate, type ExcludedArtist } from "./types";

// Removes excluded artists, keeping the order. Same key or same MBID counts as a match
export function excludeArtists(candidates: Candidate[], excluded: ExcludedArtist[]): Candidate[] {
  const keys = new Set(excluded.map((e) => e.key));
  // Leave out nulls: two artists without an MBID are not the same artist
  const mbids = new Set(excluded.flatMap((e) => (e.mbid ? [e.mbid] : [])));

  return candidates.filter((c) => !keys.has(keyOf(c)) && !(c.mbid && mbids.has(c.mbid)));
}
