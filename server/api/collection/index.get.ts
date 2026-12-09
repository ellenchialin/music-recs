import { getDb } from "../../db/client";
import { emptyCollection, getCollection } from "../../services/collections";
import { enforceRateLimit } from "../../services/rate-limit";
import { getVisitorId } from "../../services/visitor";

// GET /api/collection → { name, songs: [...], limit }. Without a cookie the answer is an empty
// list, without a query: no stand-in ID, which a forged cookie could claim (review S1).
// Reading never sets the cookie or creates rows
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, "collection");
  const visitorId = getVisitorId(event);
  if (!visitorId) return emptyCollection();
  return getCollection({ db: getDb() }, { visitorId });
});
