import { getDb } from "../db/client";
import { enforceRateLimit } from "../services/rate-limit";
import { getTrending } from "../services/trending";

// GET /api/trending → { since, songs: [...] }: the songs saved most this week, over all visitors

// The same list for everyone, and a minute late is fine: Vercel's CDN keeps it 60 s and serves the
// old copy for up to 5 more minutes while one request refreshes it, so the database answers about
// once a minute per region instead of once per visitor (the query takes ~35 ms at a million saves).
// max-age=0: browsers ask again; the CDN answers. Set here on success only, not in routeRules:
// a 429 is one address's answer, and cached it would reach everyone
const CACHE = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, "trending");
  const trending = await getTrending({ db: getDb(), now: new Date() });
  setResponseHeader(event, "Cache-Control", CACHE);
  return trending;
});
