import { collectionSongParams } from "../../../contracts/collection";
import { getDb } from "../../../db/client";
import { saveSong } from "../../../services/collections";
import { enforceRateLimit } from "../../../services/rate-limit";
import { assertSameOrigin, getOrCreateVisitorId, getVisitorId } from "../../../services/visitor";
import { toHttpError } from "../../../utils/collection-route";

// PUT /api/collection/songs/:artistMbid → the collection, with that artist's song saved.
// The Save half of a Save/Saved toggle, paired with DELETE on the same URL (like GitHub's
// PUT/DELETE /user/following/:username). PUT because it states the end result, so a retry or a
// double click lands in the same state. The server copies the song from its own cache

export default defineEventHandler(async (event) => {
  assertSameOrigin(event);
  await enforceRateLimit(event, "collection");
  const { artistMbid } = await getValidatedRouterParams(event, (input) => collectionSongParams.parse(input));
  // A save without a cookie makes a new visitor. Few per address, so a script can't set aside a
  // crowd of them to age into trending (review S1); a household shares an address, hence 20
  if (!getVisitorId(event)) await enforceRateLimit(event, "newVisitor");
  const visitorId = getOrCreateVisitorId(event);

  try {
    return await saveSong({ db: getDb(), now: new Date() }, { visitorId, artistMbid });
  } catch (err) {
    toHttpError(err);
  }
});
