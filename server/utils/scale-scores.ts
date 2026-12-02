// ListenBrainz scores similarity with raw counts whose size depends on the seed (Nubya Garcia's
// best match scores 376, Jungle's 1242), so one seed's list would drown out another's when they're
// merged. Each list is scaled on its own: every score divided by that list's highest.
//
// Rules (each is a test in scale-scores.test.ts):
// - the highest score becomes 1, the others their share of it
// - the output has the same length and order as the input
// - an empty list gives an empty list
// - when the highest score is 0, every score becomes 0 (never NaN)
export function scaleScores(scores: number[]): number[] {
  // Starting from 0 covers the empty list (Math.max() alone is -Infinity)
  const highest = Math.max(0, ...scores);
  return scores.map((score) => (highest > 0 ? score / highest : 0));
}
