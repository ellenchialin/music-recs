import { z } from "zod";
import { getDb } from "../../../db/client";
import { emptyCollection, removeSong } from "../../../services/collections";
import { enforceRateLimit } from "../../../services/rate-limit";
import { mbid } from "../../../services/recommendations-query";
import { assertSameOrigin, getVisitorId } from "../../../services/visitor";
import { toHttpError } from "../../../utils/collection-route";

// DELETE /api/collection/songs/:artistMbid → the collection, without that artist's song.
// The Saved half of the toggle. An artist that isn't saved changes nothing (still 200), and
// neither does a request without a cookie: it has no collection to change
const params = z.object({ artistMbid: mbid });

export default defineEventHandler(async (event) => {
  assertSameOrigin(event);
  await enforceRateLimit(event, "collection");
  const { artistMbid } = await getValidatedRouterParams(event, (input) => params.parse(input));
  const visitorId = getVisitorId(event);
  if (!visitorId) return emptyCollection();

  try {
    return await removeSong({ db: getDb(), now: new Date() }, { visitorId, artistMbid });
  } catch (err) {
    toHttpError(err);
  }
});
