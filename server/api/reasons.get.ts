import { getReasonsWriter, musicDeps } from "../services/clients";
import { enforceRateLimit, visitorKey } from "../services/rate-limit";
import { streamReasons, type ReasonsEvent } from "../services/reasons";
import { reasonsQuery } from "../services/recommendations-query";

// GET /api/reasons?seed=…&exclude=…&popularity=…&first=… → a Server-Sent Events stream, the same
// query as /api/recommendations (MBIDs). Events: "reason" { artist, mbid, reason } for each record, cached ones
// first; then "done" {}, or "stopped" { why: off | limit | failed | timeout }
export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, "reasons");
  const { seeds, exclude, popularity, first } = await getValidatedQuery(event, (query) => reasonsQuery.parse(query));
  return sendEvents<ReasonsEvent>(
    event,
    (send, signal) =>
      streamReasons(
        { ...musicDeps(visitorKey(event)), writer: getReasonsWriter() },
        { seeds, exclude, popularity, first },
        send,
        signal,
      ),
    // Rebuilding the list failed (MusicBrainz down, say): the page keeps "Similar to …" and can retry
    { label: "Reasons", onError: (send) => send({ type: "stopped", why: "failed" }) },
  );
});
