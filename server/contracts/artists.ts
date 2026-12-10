import { z } from "zod";

// GET /api/artists/known and /api/artists/search: the seed autocomplete. Mirrors Suggestion in
// shared/utils/suggestion-match.ts

export const artistQuery = z.object({ q: z.string().trim().min(1).max(100).describe("What the visitor typed so far") });

const suggestion = z.strictObject({
  name: z.string(),
  mbid: z.uuid(),
  disambiguation: z.string().nullable().describe('Tells same-name artists apart ("US jazz saxophonist")'),
  listeners: z.number().int().nullable().describe("ListenBrainz listeners; null when not looked up yet"),
});

export const suggestionsResponse = z.array(suggestion).describe("Matching artists, best first");
