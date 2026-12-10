import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject } from "@nestjs/common";
import { UnrecoverableError, type Job, type Queue } from "bullmq";
import { asc, inArray, lt } from "drizzle-orm";
import { artistWarmRequests, mbArtists } from "../../../server/db/schema";
import { CACHE_MAX_AGE_DAYS } from "../../../server/utils/is-fresh";
import { DB, type Db } from "../db/db.module";
import { MusicbrainzJobs } from "../musicbrainz/musicbrainz.queue";

// Housekeeping on a timer. Its own queue, not the MusicBrainz one, so these jobs don't use up that
// queue's one-a-second limit: they only decide which artists to look up and hand them over

export const MAINTENANCE_QUEUE = "maintenance";
// Requests left a round are taken next time; a round takes milliseconds
const DRAIN_BATCH = 100;
// A minute of MusicBrainz's one request a second, every hour: the rest stays free for visitors' artists
export const REFRESH_BATCH = 60;

// Each round is a job. Finished ones are deleted: at one every 10 seconds they would pile up in
// Redis's memory. The last 100 failures stay, to look at
const ROUND = { removeOnComplete: true, removeOnFail: { count: 100 } };

// Job schedulers live in Redis under these IDs, so a second worker, or a restart, updates the same
// two schedules instead of adding more, and each round runs once, not once per process
export async function scheduleMaintenance(queue: Queue) {
  await queue.upsertJobScheduler("drain-warm-requests", { every: 10_000 }, { name: "drain-warm-requests", opts: ROUND });
  await queue.upsertJobScheduler("refresh-stale", { every: 3_600_000 }, { name: "refresh-stale", opts: ROUND });
}

@Processor(MAINTENANCE_QUEUE)
export class MaintenanceProcessor extends WorkerHost {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(MusicbrainzJobs) private readonly musicbrainz: Pick<MusicbrainzJobs, "warmArtist">,
  ) {
    super();
  }

  async process(job: Job) {
    if (job.name === "drain-warm-requests") return this.drainWarmRequests();
    if (job.name === "refresh-stale") return this.refreshStale(new Date());
    throw new UnrecoverableError(`Unknown maintenance job: ${job.name}`);
  }

  // Moves the app's requests (artist_warm_requests) into the MusicBrainz queue. The rows are
  // deleted in the same transaction, after the queue took them: if Redis fails, the transaction
  // rolls back and they wait for the next round. If the commit fails after the queue took them,
  // the next round queues them again, which the queue's job IDs make harmless.
  // SKIP LOCKED: two workers draining at once each take different rows instead of the same ones
  async drainWarmRequests() {
    await this.db.transaction(async (tx) => {
      const rows = await tx
        .select({ mbid: artistWarmRequests.mbid })
        .from(artistWarmRequests)
        .orderBy(asc(artistWarmRequests.requestedAt))
        .limit(DRAIN_BATCH)
        .for("update", { skipLocked: true });
      if (rows.length === 0) return;
      for (const { mbid } of rows) await this.musicbrainz.warmArtist(mbid);
      await tx.delete(artistWarmRequests).where(inArray(artistWarmRequests.mbid, rows.map((r) => r.mbid)));
    });
  }

  // Looks up again the artists whose MusicBrainz data passed 30 days, oldest first, so a visitor
  // seldom waits on a stale artist. Artists never looked up (only in a similar list so far) are
  // left to the pages that need them: there are many, and most are never needed
  async refreshStale(now: Date) {
    const cutoff = new Date(now.getTime() - CACHE_MAX_AGE_DAYS * 24 * 3600 * 1000);
    const rows = await this.db
      .select({ mbid: mbArtists.mbid })
      .from(mbArtists)
      .where(lt(mbArtists.infoFetchedAt, cutoff))
      .orderBy(asc(mbArtists.infoFetchedAt))
      .limit(REFRESH_BATCH);
    for (const { mbid } of rows) await this.musicbrainz.warmArtist(mbid);
  }
}
