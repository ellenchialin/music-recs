import { InjectQueue, Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject, Injectable } from "@nestjs/common";
import { UnrecoverableError, type Job, type Queue } from "bullmq";
import { eq } from "drizzle-orm";
import { getArtistsByMbid } from "../../../server/cache/artists";
import { mbArtists } from "../../../server/db/schema";
import { MusicbrainzError, type MusicbrainzClient } from "../../../server/musicbrainz/client";
import { DB, type Db } from "../db/db.module";

// Every call to MusicBrainz goes through this one queue. MusicBrainz allows one request a second
// per IP; the limiter is kept in Redis, so it holds across all of this queue's workers, even in
// several processes. A visitor never waits on it: jobs fill the cache tables the pages read

export const MUSICBRAINZ_QUEUE = "musicbrainz";
// A token for the client, so tests can swap in a fake
export const MUSICBRAINZ = Symbol("MUSICBRAINZ");

type WarmArtist = { mbid: string };

// Worth another try a little later: no connection, "slow down" (429, 503) and other server errors.
// Anything else (a 400) would fail the same way every time
const isTemporary = (err: unknown) => err instanceof MusicbrainzError && (err.status === 0 || err.status === 429 || err.status >= 500);

@Injectable()
export class MusicbrainzJobs {
  constructor(@InjectQueue(MUSICBRAINZ_QUEUE) private readonly queue: Queue) {}

  // Fetch an artist's name, disambiguation and tags into mb_artists, unless they are fresh there.
  // The job ID is the artist: asking again while it waits adds nothing. "-", not ":": BullMQ
  // builds its Redis keys with ":"
  warmArtist(mbid: string) {
    return this.queue.add("warm-artist", { mbid } satisfies WarmArtist, {
      jobId: `warm-artist-${mbid}`,
      // 1 s, 2 s, 4 s, 8 s between tries
      attempts: 5,
      backoff: { type: "exponential", delay: 1000 },
      // Done jobs go, so the same artist can be warmed again later; failed ones stay a week to look at
      removeOnComplete: true,
      removeOnFail: { age: 7 * 24 * 3600 },
    });
  }
}

// 1.1 s, not 1: the limiter's window starts a few milliseconds before our request leaves, so an
// exact second measured 985 ms between two requests
@Processor(MUSICBRAINZ_QUEUE, { limiter: { max: 1, duration: 1100 } })
export class MusicbrainzProcessor extends WorkerHost {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(MUSICBRAINZ) private readonly musicbrainz: Pick<MusicbrainzClient, "getArtists">,
  ) {
    super();
  }

  async process(job: Job<WarmArtist>) {
    const now = new Date();
    try {
      // One MusicBrainz request at most: the limiter counts jobs, so a job must not make several
      const found = await getArtistsByMbid({ db: this.db, musicbrainz: this.musicbrainz, now }, [job.data.mbid]);
      // No match: MusicBrainz merged or deleted the artist since we stored it. Its stored data stays,
      // marked as looked up now, so the hourly refresh moves on instead of asking about it every
      // round (it stayed the oldest forever). Asked again in 30 days
      if (!found.has(job.data.mbid)) await this.db.update(mbArtists).set({ infoFetchedAt: now }).where(eq(mbArtists.mbid, job.data.mbid));
    } catch (err) {
      // Thrown as it is, BullMQ tries again after the backoff; UnrecoverableError fails the job now
      if (isTemporary(err)) throw err;
      throw new UnrecoverableError(err instanceof Error ? err.message : String(err));
    }
  }
}
