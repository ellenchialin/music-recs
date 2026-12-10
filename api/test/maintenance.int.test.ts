import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Queue } from "bullmq";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { artistWarmRequests, mbArtists } from "../../server/db/schema";
import { AppModule } from "../src/app.module";
import { DB, type Db } from "../src/db/db.module";
import { MAINTENANCE_QUEUE, MaintenanceProcessor, REFRESH_BATCH, scheduleMaintenance } from "../src/maintenance/maintenance.module";
import { MUSICBRAINZ, MusicbrainzJobs } from "../src/musicbrainz/musicbrainz.module";
import { emptyQueues } from "./queues";

// The real music_test and Redis; the MusicBrainz queue is a spy that records which artists it was
// handed, so these tests look only at what the maintenance jobs decide

const DAY = 24 * 3600 * 1000;

function spyJobs(opts: { slow?: boolean; fail?: boolean } = {}) {
  const warmed: string[] = [];
  return {
    warmed,
    jobs: {
      async warmArtist(mbid: string) {
        if (opts.slow) await new Promise((resolve) => setTimeout(resolve, 50));
        if (opts.fail) throw new Error("Redis is unreachable");
        warmed.push(mbid);
      },
    },
  };
}

describe("the maintenance jobs", () => {
  let app: INestApplication | undefined;

  beforeEach(async () => {
    await emptyQueues();
  });

  afterEach(async () => {
    await app?.close();
    // The schedules live in Redis: left there, they would run in the next test file's app
    await emptyQueues();
  });

  async function start(jobs: ReturnType<typeof spyJobs>["jobs"]) {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MusicbrainzJobs)
      .useValue(jobs)
      .overrideProvider(MUSICBRAINZ)
      .useValue({})
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    const db = app.get<Db>(DB);
    await db.execute(sql`truncate mb_artists cascade`);
    return { db, maintenance: app.get(MaintenanceProcessor) };
  }

  async function storeArtists(db: Db, artists: { mbid: string; infoFetchedAt: Date | null }[]) {
    await db.insert(mbArtists).values(artists.map((a, i) => ({ ...a, name: `Artist ${i}`, nameNorm: `artist ${i}` })));
  }

  describe("handing over the app's requests", () => {
    it("passes every waiting artist to the MusicBrainz queue and clears the requests", async () => {
      const spy = spyJobs();
      const { db, maintenance } = await start(spy.jobs);
      const mbids = [randomUUID(), randomUUID(), randomUUID()];
      await storeArtists(db, mbids.map((mbid) => ({ mbid, infoFetchedAt: null })));
      await db.insert(artistWarmRequests).values(mbids.map((mbid) => ({ mbid })));

      await maintenance.drainWarmRequests();

      expect(spy.warmed.sort()).toEqual([...mbids].sort());
      expect(await db.select().from(artistWarmRequests)).toEqual([]);
    });

    it("keeps the requests when the queue can't take them, for the next round", async () => {
      const { db, maintenance } = await start(spyJobs({ fail: true }).jobs);
      const mbid = randomUUID();
      await storeArtists(db, [{ mbid, infoFetchedAt: null }]);
      await db.insert(artistWarmRequests).values({ mbid });

      await expect(maintenance.drainWarmRequests()).rejects.toThrow(/unreachable/);

      expect(await db.select({ mbid: artistWarmRequests.mbid }).from(artistWarmRequests)).toEqual([{ mbid }]);
    });

    it("hands each request over once when two workers drain at the same time", async () => {
      const spy = spyJobs({ slow: true });
      const { db, maintenance } = await start(spy.jobs);
      const mbids = [randomUUID(), randomUUID(), randomUUID()];
      await storeArtists(db, mbids.map((mbid) => ({ mbid, infoFetchedAt: null })));
      await db.insert(artistWarmRequests).values(mbids.map((mbid) => ({ mbid })));

      await Promise.all([maintenance.drainWarmRequests(), maintenance.drainWarmRequests()]);

      expect(spy.warmed.sort()).toEqual([...mbids].sort());
    });
  });

  describe("refreshing stale artists", () => {
    it("queues artists looked up over 30 days ago, oldest first, and leaves the rest", async () => {
      const spy = spyJobs();
      const { db, maintenance } = await start(spy.jobs);
      const now = new Date("2026-12-10T12:00:00Z");
      const [old, older, fresh, never] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      await storeArtists(db, [
        { mbid: old, infoFetchedAt: new Date(now.getTime() - 31 * DAY) },
        { mbid: older, infoFetchedAt: new Date(now.getTime() - 90 * DAY) },
        { mbid: fresh, infoFetchedAt: new Date(now.getTime() - 29 * DAY) },
        // Only in a similar list so far: looked up when a page needs it, not ahead of time
        { mbid: never, infoFetchedAt: null },
      ]);

      await maintenance.refreshStale(now);

      expect(spy.warmed).toEqual([older, old]);
    });

    it(`queues at most ${REFRESH_BATCH} artists a round`, async () => {
      const spy = spyJobs();
      const { db, maintenance } = await start(spy.jobs);
      const now = new Date("2026-12-10T12:00:00Z");
      await storeArtists(
        db,
        Array.from({ length: REFRESH_BATCH + 5 }, (_, i) => ({ mbid: randomUUID(), infoFetchedAt: new Date(now.getTime() - (40 + i) * DAY) })),
      );

      await maintenance.refreshStale(now);

      expect(spy.warmed).toHaveLength(REFRESH_BATCH);
    });
  });

  it("schedules both jobs once, however many times the worker starts", async () => {
    await start(spyJobs().jobs);
    const queue = new Queue(MAINTENANCE_QUEUE, { connection: { url: process.env.REDIS_URL } });

    await scheduleMaintenance(queue);
    await scheduleMaintenance(queue);

    const schedulers = await queue.getJobSchedulers();
    await queue.close();
    expect(schedulers.map((s) => ({ id: s.key, every: Number(s.every) })).sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: "drain-warm-requests", every: 10_000 },
      { id: "refresh-stale", every: 3_600_000 },
    ]);
  });

  it("keeps no finished rounds in Redis, where one every 10 seconds would pile up", async () => {
    await start(spyJobs().jobs);
    const queue = new Queue(MAINTENANCE_QUEUE, { connection: { url: process.env.REDIS_URL } });

    await scheduleMaintenance(queue);

    const schedulers = await queue.getJobSchedulers();
    await queue.close();
    for (const scheduler of schedulers) {
      expect(scheduler.template?.opts).toMatchObject({ removeOnComplete: true, removeOnFail: { count: 100 } });
    }
  });
});
