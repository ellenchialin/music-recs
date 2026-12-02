import { z } from "zod";
import { getDb } from "../../db/client";
import { MusicbrainzError, type MusicbrainzClient } from "../../musicbrainz/client";
import { logIfUpstreamFailure } from "../../utils/upstream-error";
import { getListenbrainzClient, getMusicbrainzClient } from "../../services/clients";
import { enforceRateLimit, visitorKey } from "../../services/rate-limit";
import { searchArtistSuggestions } from "../../services/artist-search";
import { normalizeArtistName } from "../../../shared/utils/normalize-artist-name";
import type { Suggestion } from "../../../shared/utils/suggestion-match";

// GET /api/artists/search?q=jungle → [{ name, mbid, disambiguation, listeners }] for the seed
// autocomplete and for choosing the artist an old name-only link meant
const query = z.object({ q: z.string().trim().min(1).max(100) });

// Cached for a day by the normalized text: MusicBrainz allows one request a second for the whole
// site. Only the search is cached, not the route: a cached route would skip the rate limit on hits
// and replay the first caller's response headers to others. A miss is charged to the visitor who
// caused it (their MusicBrainz client), a hit to nobody
const cachedSearch = defineCachedFunction(
  async (q: string, musicbrainz: MusicbrainzClient): Promise<Suggestion[]> =>
    searchArtistSuggestions({ db: getDb(), musicbrainz, listenbrainz: getListenbrainzClient(), now: new Date() }, q),
  { name: "musicbrainz-artist-search", maxAge: 60 * 60 * 24, getKey: (q: string) => normalizeArtistName(q) },
);

export default defineEventHandler(async (event) => {
  // Cache hits count too: the limit is on calling this API
  await enforceRateLimit(event, "search");
  const { q } = await getValidatedQuery(event, (input) => query.parse(input));
  try {
    return await cachedSearch(q, getMusicbrainzClient(visitorKey(event)));
  } catch (err) {
    // Over the visitor's (or the site's) MusicBrainz budget: the input says to wait a moment
    if (err instanceof MusicbrainzError && err.status === 429) {
      throw createError({ statusCode: 429, statusMessage: "Too many requests, try again in a minute" });
    }
    if (logIfUpstreamFailure(err)) {
      throw createError({ statusCode: 502, statusMessage: "Music data is unavailable, try again later" });
    }
    throw err;
  }
});
