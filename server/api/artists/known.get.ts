import { artistQuery } from "../../contracts/artists";
import { getDb } from "../../db/client";
import { searchKnownArtists } from "../../services/known-artists";
import { enforceRateLimit } from "../../services/rate-limit";

// GET /api/artists/known?q=radioh → [{ name, mbid, disambiguation, listeners }] from our own
// database, in milliseconds. The autocomplete shows these while /api/artists/search waits on MusicBrainz
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, "knownSearch");
  const { q } = await getValidatedQuery(event, (input) => artistQuery.parse(input));
  return searchKnownArtists(getDb(), q);
});
