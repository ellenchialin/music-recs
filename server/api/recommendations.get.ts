import { MusicbrainzError } from "../musicbrainz/client";
import { logIfUpstreamFailure } from "../utils/upstream-error";
import { v3Deps } from "../services/clients";
import { enforceRateLimit, visitorKey } from "../services/rate-limit";
import { SeedNotFoundError } from "../services/recommendations";
import { getRecommendationsV3 } from "../services/recommendations-v3";
import { recommendationsQuery } from "../services/recommendations-query";

// GET /api/recommendations?seed=<mbid>&seed=<mbid> (&exclude=<mbid>… when exploring,
// &popularity=obscure|mainstream for the slider).
// Rate-limits, validates, calls the service and maps errors to status codes
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, "recommendations");
  const { seeds, exclude, popularity } = await getValidatedQuery(event, (query) => recommendationsQuery.parse(query));

  try {
    return await getRecommendationsV3(
      v3Deps(visitorKey(event)),
      // Answer as soon as the list is known; the page fetches uncached previews from /api/previews
      { seeds, exclude, popularity, previews: "cached" },
    );
  } catch (err) {
    // 404: an MBID MusicBrainz doesn't know (merged or deleted since the link was made)
    if (err instanceof SeedNotFoundError) {
      throw createError({
        statusCode: 404,
        statusMessage: "Artist not found",
        data: { seed: err.seed, suggestions: err.suggestions },
      });
    }
    // Over the visitor's (or the site's) MusicBrainz budget: the page says to wait a minute
    if (err instanceof MusicbrainzError && err.status === 429) {
      throw createError({ statusCode: 429, statusMessage: "Too many requests, try again in a minute" });
    }
    // The cause goes to the log, not to the visitor
    if (logIfUpstreamFailure(err)) {
      throw createError({ statusCode: 502, statusMessage: "Music data is unavailable, try again later" });
    }
    throw err;
  }
});
