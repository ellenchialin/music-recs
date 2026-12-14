import { getDb } from "../../db/client";
import { emptyCollection, getCollection } from "../../services/collections";
import { enforceRateLimit } from "../../services/rate-limit";
import { getVisitorId } from "../../services/visitor";

// GET /api/collection → { name, songs: [...], limit }. Without a cookie the answer is an empty
// list, without a query: no stand-in ID, which a forged cookie could claim (review S1).
// Reading never sets the cookie or creates rows.
// Every page asks for it on load, so the cookie-less answer comes before the rate limit: it needs
// no database, and counting it would write to Postgres (waking Neon) on every first visit
// (review S1, 2026-12-14). Any cookie, forged or real, is still counted
export default defineEventHandler(async (event) => {
  const visitorId = getVisitorId(event);
  if (!visitorId) return emptyCollection();
  await enforceRateLimit(event, "collection");
  return getCollection({ db: getDb() }, { visitorId });
});
