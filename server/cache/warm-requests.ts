import type { Db } from "../db/client";
import { artistWarmRequests } from "../db/schema";

// Asks the worker (api/) to look these artists up in MusicBrainz when it can, at its pace of one
// request a second. The artists must already be stored. Asking again while one waits changes
// nothing, so the row keeps the first request's time (and its tries) and the worker serves the
// oldest first
export async function requestArtistWarm(db: Db, mbids: string[], now: Date): Promise<void> {
  if (mbids.length === 0) return;
  await db
    .insert(artistWarmRequests)
    .values(mbids.map((mbid) => ({ mbid, requestedAt: now, runAfter: now })))
    .onConflictDoNothing();
}
