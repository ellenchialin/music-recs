import type { H3Event } from "h3";
import { CollectionFullError, SongUnavailableError } from "../services/collections";
import { getVisitorId } from "../services/visitor";

// Shared by the /api/collection routes, so they answer the same way

// For reads and removes without a cookie: the nil UUID belongs to no visitor (random IDs are
// version 4 and never all zeros), so the service finds no collection and changes nothing
const NO_VISITOR = "00000000-0000-0000-0000-000000000000";

export function visitorOrNobody(event: H3Event): string {
  return getVisitorId(event) ?? NO_VISITOR;
}

// The service's errors as HTTP. Anything else is a bug and stays a 500
export function toHttpError(err: unknown): never {
  if (err instanceof SongUnavailableError) throw createError({ statusCode: 422, statusMessage: "This artist has no song to save yet" });
  if (err instanceof CollectionFullError) throw createError({ statusCode: 409, statusMessage: err.message });
  throw err;
}
