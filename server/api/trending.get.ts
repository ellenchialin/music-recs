import { getDb } from "../db/client";
import { enforceRateLimit } from "../services/rate-limit";
import { getTrending } from "../services/trending";

// GET /api/trending → { since, songs: [...] }: the songs saved most this week, over all visitors
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, "trending");
  return getTrending({ db: getDb(), now: new Date() });
});
