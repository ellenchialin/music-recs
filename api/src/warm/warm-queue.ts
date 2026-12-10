import { Inject, Injectable, Logger, type BeforeApplicationShutdown } from "@nestjs/common";
import { asc, eq, lt, lte } from "drizzle-orm";
import { getArtistsByMbid } from "../../../server/cache/artists";
import { requestArtistWarm } from "../../../server/cache/warm-requests";
import { artistWarmRequests, mbArtists } from "../../../server/db/schema";
import { MusicbrainzError, type MusicbrainzClient } from "../../../server/musicbrainz/client";
import { CACHE_MAX_AGE_DAYS } from "../../../server/utils/is-fresh";
import { DB, type Db } from "../db/db.module";

// Every call the worker makes to MusicBrainz goes through this queue, a table in Postgres
// (artist_warm_requests): the app adds artists it needed while MusicBrainz was busy, the hourly
// refresh adds stale ones, and one loop looks them up at one request a second. A visitor never
// waits on it: lookups fill the cache tables the pages read.
//
// The pace is kept in this process, so run one worker: a second one would double it. Two workers
// would still never take the same artist (SKIP LOCKED below)

// A token for the client, so tests can swap in a fake
export const MUSICBRAINZ = Symbol("MUSICBRAINZ");

// 1.1 s, not 1: MusicBrainz counts by when requests arrive, and ours leave a few ms after the timer
const PACE_MS = 1100;
// How long the loop sleeps when nothing is due. Each round is one small query; whether a hosted
// database should be woken this often is Part 6's deployment question
const IDLE_MS = 10_000;
const MAX_ATTEMPTS = 5;
// A minute of MusicBrainz's one request a second, every hour: the rest stays free for visitors' artists
export const REFRESH_BATCH = 60;
const REFRESH_EVERY_MS = 3_600_000;

// Worth another try a little later: no connection, "slow down" (429, 503) and other server errors.
// Anything else (a 400) would fail the same way every time
const isTemporary = (err: unknown) => err instanceof MusicbrainzError && (err.status === 0 || err.status === 429 || err.status >= 500);

@Injectable()
export class WarmQueue implements BeforeApplicationShutdown {
  private readonly logger = new Logger(WarmQueue.name);
  private running?: Promise<void>;
  private stopping = false;
  private wake?: () => void;
  private refreshTimer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(MUSICBRAINZ) private readonly musicbrainz: Pick<MusicbrainzClient, "getArtists">,
  ) {}

  // Looks up the oldest artist that is due, if any, with one MusicBrainz request at most. Answers
  // whether it took one. The row stays locked until it is settled: SKIP LOCKED lets a second
  // worker take the next artist instead of waiting for this one or repeating it
  async warmNext(now = new Date()): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [request] = await tx
        .select()
        .from(artistWarmRequests)
        .where(lte(artistWarmRequests.runAfter, now))
        .orderBy(asc(artistWarmRequests.requestedAt))
        .limit(1)
        .for("update", { skipLocked: true });
      if (!request) return false;
      const done = eq(artistWarmRequests.mbid, request.mbid);

      try {
        const found = await getArtistsByMbid({ db: this.db, musicbrainz: this.musicbrainz, now }, [request.mbid]);
        // No match: MusicBrainz merged or deleted the artist since we stored it. Its stored data
        // stays, marked as looked up now, so the hourly refresh moves on instead of asking about it
        // every round (it stayed the oldest forever). Asked again in 30 days
        if (!found.has(request.mbid)) await tx.update(mbArtists).set({ infoFetchedAt: now }).where(eq(mbArtists.mbid, request.mbid));
      } catch (err) {
        const attempts = request.attempts + 1;
        if (isTemporary(err) && attempts < MAX_ATTEMPTS) {
          // 2, 4, 8, 16 s: MusicBrainz's 503s usually pass within seconds
          await tx.update(artistWarmRequests).set({ attempts, runAfter: new Date(now.getTime() + 1000 * 2 ** attempts) }).where(done);
          return true;
        }
        this.logger.warn(`Gave up on artist ${request.mbid} after ${attempts} tries: ${err instanceof Error ? err.message : String(err)}`);
        // Marked as looked up, like a missing artist above: otherwise it stays the oldest stale one
        // and the hourly refresh asks again every round (review of Part 5c, S1). Tried again in 30 days
        await tx.update(mbArtists).set({ infoFetchedAt: now }).where(eq(mbArtists.mbid, request.mbid));
      }
      await tx.delete(artistWarmRequests).where(done);
      return true;
    });
  }

  // Asks again for the artists whose MusicBrainz data passed 30 days, oldest first, so a visitor
  // seldom waits on a stale artist. Artists never looked up (only in a similar list so far) are
  // left to the pages that need them: there are many, and most are never needed
  async refreshStale(now = new Date()) {
    const cutoff = new Date(now.getTime() - CACHE_MAX_AGE_DAYS * 24 * 3600 * 1000);
    const rows = await this.db
      .select({ mbid: mbArtists.mbid })
      .from(mbArtists)
      .where(lt(mbArtists.infoFetchedAt, cutoff))
      .orderBy(asc(mbArtists.infoFetchedAt))
      .limit(REFRESH_BATCH);
    await requestArtistWarm(this.db, rows.map((r) => r.mbid), now);
  }

  // Started by main.ts, not by the module: tests build the app too, and must not start a loop
  start() {
    if (this.running) return;
    this.stopping = false;
    this.running = this.loop();
    this.refreshTimer = setInterval(() => void this.refreshStale().catch((err) => this.logger.error(err)), REFRESH_EVERY_MS);
  }

  // Lets the lookup in progress finish, so no request is left half done
  async stop() {
    this.stopping = true;
    clearInterval(this.refreshTimer);
    this.wake?.();
    await this.running;
    this.running = undefined;
  }

  // Before, not on, shutdown: the database connection closes on shutdown, and the loop may still use it
  beforeApplicationShutdown() {
    return this.stop();
  }

  private async loop() {
    while (!this.stopping) {
      const started = Date.now();
      let worked = false;
      try {
        worked = await this.warmNext();
      } catch (err) {
        // The database is unreachable, most likely: wait a round, don't stop
        this.logger.error(err);
      }
      await this.sleep(worked ? started + PACE_MS - Date.now() : IDLE_MS);
    }
  }

  // A timer stop() can cut short
  private sleep(ms: number) {
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.wake = undefined;
        resolve();
      };
      const timer = setTimeout(done, Math.max(0, ms));
      this.wake = done;
    });
  }
}
