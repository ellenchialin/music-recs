import { getDb } from "../db/client";
import { logIfUpstreamFailure } from "../utils/upstream-error";
import { getItunesClient, getLastfmClient } from "../services/clients";
import { enforceRateLimit } from "../services/rate-limit";
import { SeedNotFoundError, getRecommendations } from "../services/recommendations";
import { recommendationsQuery } from "../services/recommendations-query";

// GET /api/recommendations?seed=Tame%20Impala&seed=Kokoroko (&exclude=… when exploring,
// &popularity=obscure|mainstream for the slider).
// Rate-limits, validates, calls the service and maps errors to status codes
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, "recommendations");
  const { seeds, exclude, popularity } = await getValidatedQuery(event, (query) => recommendationsQuery.parse(query));

  try {
    return await getRecommendations(
      { db: getDb(), lastfm: getLastfmClient(), itunes: getItunesClient(), now: new Date() },
      // Answer as soon as the list is known; the page fetches uncached previews from /api/previews
      { seeds, exclude, popularity, previews: "cached" },
    );
  } catch (err) {
    // 404 with similar names the page can suggest
    if (err instanceof SeedNotFoundError) {
      throw createError({
        statusCode: 404,
        statusMessage: "Artist not found",
        data: { seed: err.seed, suggestions: err.suggestions },
      });
    }
    // The cause goes to the log, not to the visitor
    if (logIfUpstreamFailure(err)) {
      throw createError({ statusCode: 502, statusMessage: "Music data is unavailable, try again later" });
    }
    throw err;
  }
});
