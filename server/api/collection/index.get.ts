import { getDb } from "../../db/client";
import { getCollection } from "../../services/collections";
import { enforceRateLimit } from "../../services/rate-limit";
import { visitorOrNobody } from "../../utils/collection-route";

// GET /api/collection → { name, songs: [...], limit }. A visitor without a cookie gets an empty
// list; reading never sets the cookie or creates rows
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, "collection");
  return getCollection({ db: getDb() }, { visitorId: visitorOrNobody(event) });
});
