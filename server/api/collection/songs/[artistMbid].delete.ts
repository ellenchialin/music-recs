import { z } from "zod";
import { getDb } from "../../../db/client";
import { removeSong } from "../../../services/collections";
import { enforceRateLimit } from "../../../services/rate-limit";
import { mbid } from "../../../services/recommendations-query";
import { assertSameOrigin } from "../../../services/visitor";
import { toHttpError, visitorOrNobody } from "../../../utils/collection-route";

// DELETE /api/collection/songs/:artistMbid → the collection, without that artist's song.
// The Saved half of the toggle. An artist that isn't saved changes nothing (still 200)
const params = z.object({ artistMbid: mbid });

export default defineEventHandler(async (event) => {
  assertSameOrigin(event);
  await enforceRateLimit(event, "collection");
  const { artistMbid } = await getValidatedRouterParams(event, (input) => params.parse(input));

  try {
    return await removeSong({ db: getDb(), now: new Date() }, { visitorId: visitorOrNobody(event), artistMbid });
  } catch (err) {
    toHttpError(err);
  }
});
