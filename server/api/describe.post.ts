import { describeRequest } from "../contracts/describe";
import { getTasteModel, musicDeps } from "../services/clients";
import { enforceRateLimit, visitorKey } from "../services/rate-limit";
import { runTasteAgent, type TasteAgentEvent } from "../services/taste-agent";
import { assertSameOrigin } from "../services/visitor";

// POST /api/describe { description } → a Server-Sent Events stream of the taste agent's work:
// "step" { id, label, status, summary? } as each lookup starts and ends, then "suggestion"
// { artists: [{ name, mbid, why }] } and "done", or "stopped" { why: off | limit | failed | timeout | nothing }.
// POST because the description is free text, and only from our own pages, since each run costs
export default defineEventHandler(async (event) => {
  assertSameOrigin(event);
  await enforceRateLimit(event, "describe");
  const { description } = await readValidatedBody(event, (body) => describeRequest.parse(body));
  return sendEvents<TasteAgentEvent>(
    event,
    (send, signal) =>
      runTasteAgent({ ...musicDeps(visitorKey(event)), model: getTasteModel() }, description, send, signal),
    { label: "Describe", onError: (send) => send({ type: "stopped", why: "failed" }) },
  );
});
