import { z } from "zod";
import { DEFAULT_POPULARITY, POPULARITY_SETTINGS } from "../../../shared/types/popularity";
import { logIfUpstreamFailure } from "../../utils/upstream-error";
import { NotEnoughSongsError, createBlindTest } from "../../services/blind-tests";
import { MusicbrainzError } from "../../musicbrainz/client";
import { musicDeps } from "../../services/clients";
import { enforceRateLimit, visitorKey } from "../../services/rate-limit";
import { mbid } from "../../services/recommendations-query";
import { SeedNotFoundError } from "../../services/recommendations";
import { assertSameOrigin, getOrCreateVisitorId } from "../../services/visitor";

// POST /api/blind-tests { seeds: [mbid], popularity? } → { id, songs: [{ position, previewUrl }] }
const body = z.object({
  seeds: z.array(mbid).min(1).max(3),
  // The slider setting of the list the visitor came from
  popularity: z.enum(POPULARITY_SETTINGS).default(DEFAULT_POPULARITY),
});

export default defineEventHandler(async (event) => {
  assertSameOrigin(event);
  await enforceRateLimit(event, "blindTest");
  const { seeds, popularity } = await readValidatedBody(event, (input) => body.parse(input));
  const visitorId = getOrCreateVisitorId(event);

  try {
    return await createBlindTest(musicDeps(visitorKey(event)), { visitorId, seeds, popularity });
  } catch (err) {
    if (err instanceof NotEnoughSongsError) {
      throw createError({ statusCode: 422, statusMessage: "Not enough songs with previews for these artists" });
    }
    if (err instanceof SeedNotFoundError) throw createError({ statusCode: 404, statusMessage: "Artist not found" });
    // Over the visitor's (or the site's) MusicBrainz budget: the page says to wait a minute
    if (err instanceof MusicbrainzError && err.status === 429) {
      throw createError({ statusCode: 429, statusMessage: "Too many requests, try again in a minute" });
    }
    if (logIfUpstreamFailure(err)) {
      throw createError({ statusCode: 502, statusMessage: "Music data is unavailable, try again later" });
    }
    throw err;
  }
});
