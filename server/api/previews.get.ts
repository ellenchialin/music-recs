import { v3Deps } from "../services/clients";
import { enforceRateLimit, visitorKey } from "../services/rate-limit";
import { streamPreviewsV3, type PreviewEventV3 } from "../services/recommendations-v3";
import { previewsQuery } from "../services/recommendations-query";

// GET /api/previews?artist=<mbid>&artist=<mbid> → a Server-Sent Events stream: "preview" { mbid,
// track, preview } for each artist as its lookup finishes, then "done". The recommendations list
// answers before uncached previews are looked up; the page asks here once for all of them.
// If it fails partway it just ends without "done", and the page offers Retry for the rest
export default defineEventHandler(async (event) => {
  const { artists } = await getValidatedQuery(event, (query) => previewsQuery.parse(query));
  await enforceRateLimit(event, "previews", artists.length);
  return sendEvents<PreviewEventV3>(event, (send, signal) => streamPreviewsV3(v3Deps(visitorKey(event)), artists, send, signal), { label: "Previews" });
});
