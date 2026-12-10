import { z } from "zod";
import { DEFAULT_POPULARITY, POPULARITY_SETTINGS } from "../../shared/types/popularity";
import { mbid } from "./recommendations";

// The Taste Check (blind test): create a round, rate it, and the results over all visitors.
// The stats mirror shared/types/stats.ts

export const blindTestRequest = z.object({
  seeds: z.array(mbid).min(1).max(3),
  // The slider setting of the list the visitor came from
  popularity: z.enum(POPULARITY_SETTINGS).default(DEFAULT_POPULARITY),
});

export const blindTestResponse = z
  .strictObject({
    id: z.uuid(),
    songs: z.array(z.strictObject({ position: z.number().int(), previewUrl: z.url() })),
  })
  .describe("Three previews in random order; which ones were recommended stays hidden until rated");

export const ratingsParams = z.object({ id: z.uuid().describe("The round, from POST /api/blind-tests") });
export const ratingsRequest = z.object({
  ratings: z.array(z.number().int().min(1).max(5)).length(3).describe("One rating per song, in position order"),
});

export const ratingsResponse = z
  .array(
    z.strictObject({
      position: z.number().int(),
      artist: z.string(),
      title: z.string(),
      isRecommended: z.boolean().describe("false for the control song, picked outside the recommendations"),
      rating: z.number().int().nullable(),
    }),
  )
  .describe("The round revealed");

const ratingStats = {
  visitors: z.number().int(),
  ratings: z.number().int(),
  recommendedMean: z.number(),
  controlMean: z.number(),
  difference: z.number().describe("recommendedMean − controlMean, both means over visitors"),
  ci: z.tuple([z.number(), z.number()]).nullable().describe("95% confidence interval for difference; null with fewer than two visitors"),
};

export const statsResponse = z.strictObject({
  versions: z.array(z.strictObject({ algoVersion: z.string(), ...ratingStats })).describe("Per algorithm version, oldest first; Balanced rounds only"),
  settings: z
    .array(z.strictObject({ popularity: z.enum(POPULARITY_SETTINGS), ...ratingStats }))
    .describe("The current version's rounds per slider setting; settings nobody played are left out"),
});
