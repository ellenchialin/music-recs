import { collectionSongParams } from "../../../contracts/collection";
import { getDb } from "../../../db/client";
import { emptyCollection, removeSong } from "../../../services/collections";
import { enforceRateLimit } from "../../../services/rate-limit";
import { assertSameOrigin, getVisitorId } from "../../../services/visitor";
import { toHttpError } from "../../../utils/collection-route";

// DELETE /api/collection/songs/:artistMbid → the collection, without that artist's song.
// The Saved half of the toggle. An artist that isn't saved changes nothing (still 200), and
// neither does a request without a cookie: it has no collection to change

export default defineEventHandler(async (event) => {
  assertSameOrigin(event);
  await enforceRateLimit(event, "collection");
  const { artistMbid } = await getValidatedRouterParams(event, (input) => collectionSongParams.parse(input));
  const visitorId = getVisitorId(event);
  if (!visitorId) return emptyCollection();

  try {
    return await removeSong({ db: getDb(), now: new Date() }, { visitorId, artistMbid });
  } catch (err) {
    toHttpError(err);
  }
});
