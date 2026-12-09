import { CollectionFullError, SongUnavailableError } from "../services/collections";

// The collection service's errors as HTTP, shared by the /api/collection write routes.
// Anything else is a bug and stays a 500
export function toHttpError(err: unknown): never {
  if (err instanceof SongUnavailableError) throw createError({ statusCode: 422, statusMessage: "This artist has no song to save yet" });
  if (err instanceof CollectionFullError) throw createError({ statusCode: 409, statusMessage: err.message });
  throw err;
}
