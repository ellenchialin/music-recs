import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { artistWarmRequests, mbArtists } from "../../server/db/schema";
import { MusicbrainzError } from "../../server/musicbrainz/client";
import { AppModule } from "../src/app.module";
import { DB, type Db } from "../src/db/db.module";
import { MUSICBRAINZ, REFRESH_BATCH, WarmQueue } from "../src/warm/warm-queue";

// The real Nest app and music_test; only MusicBrainz is a fake, which records when it was called
// and for which artists

const SECOND = 1000;
const HOUR = 3600 * SECOND;
const DAY = 24 * HOUR;
const now = new Date("2026-12-10T12:00:00Z");

type Call = { mbids: string[]; at: number };

function fakeMusicbrainz(opts: { fail?: (call: number) => Error | undefined; found?: boolean; slow?: boolean } = {}) {
  const calls: Call[] = [];
  const client = {
    async getArtists(mbids: string[]) {
      calls.push({ mbids, at: Date.now() });
      if (opts.slow) await new Promise((resolve) => setTimeout(resolve, 100));
      const error = opts.fail?.(calls.length);
      if (error) throw error;
      if (opts.found === false) return new Map();
      return new Map(mbids.map((mbid) => [mbid, { mbid, name: `Found ${mbid.slice(0, 8)}`, disambiguation: null, score: 100, tags: ["rock"] }]));
    },
  };
  return { calls, client };
}

describe("the warm queue", () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  async function start(musicbrainz: ReturnType<typeof fakeMusicbrainz>["client"]) {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(MUSICBRAINZ).useValue(musicbrainz).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    const db = app.get<Db>(DB);
    await db.execute(sql`truncate mb_artists cascade`);
    return { db, queue: app.get(WarmQueue) };
  }

  // Stored artists (requests point at them), and a request for each when `requested` is given
  async function storeArtists(db: Db, artists: { mbid: string; infoFetchedAt?: Date | null; requested?: Date }[]) {
    await db.insert(mbArtists).values(artists.map((a, i) => ({ mbid: a.mbid, infoFetchedAt: a.infoFetchedAt ?? null, name: `Artist ${i}`, nameNorm: `artist ${i}` })));
    const requests = artists.filter((a) => a.requested);
    if (requests.length > 0) {
      await db.insert(artistWarmRequests).values(requests.map((a) => ({ mbid: a.mbid, requestedAt: a.requested!, runAfter: a.requested! })));
    }
  }

  const waiting = (db: Db) => db.select().from(artistWarmRequests);

  describe("looking up a waiting artist", () => {
    it("stores it in the cache the pages read from and clears its request", async () => {
      const musicbrainz = fakeMusicbrainz();
      const { db, queue } = await start(musicbrainz.client);
      const mbid = randomUUID();
      await storeArtists(db, [{ mbid, requested: now }]);

      expect(await queue.warmNext(now)).toBe(true);

      const [row] = await db.select().from(mbArtists).where(eq(mbArtists.mbid, mbid));
      expect(row).toMatchObject({ name: `Found ${mbid.slice(0, 8)}`, tags: ["rock"] });
      expect(await waiting(db)).toEqual([]);
    });

    it("takes the oldest request first, one at a time", async () => {
      const musicbrainz = fakeMusicbrainz();
      const { db, queue } = await start(musicbrainz.client);
      const [newer, older] = [randomUUID(), randomUUID()];
      await storeArtists(db, [
        { mbid: newer, requested: new Date(now.getTime() - HOUR) },
        { mbid: older, requested: new Date(now.getTime() - DAY) },
      ]);

      await queue.warmNext(now);

      expect(musicbrainz.calls.map((c) => c.mbids)).toEqual([[older]]);
      expect((await waiting(db)).map((r) => r.mbid)).toEqual([newer]);
    });

    it("answers false and calls nobody when nothing is waiting", async () => {
      const musicbrainz = fakeMusicbrainz();
      const { queue } = await start(musicbrainz.client);

      expect(await queue.warmNext(now)).toBe(false);
      expect(musicbrainz.calls).toEqual([]);
    });

    it("tries again 2 seconds later when MusicBrainz answers 503, and not sooner", async () => {
      const musicbrainz = fakeMusicbrainz({ fail: (call) => (call === 1 ? new MusicbrainzError("artist lookup: HTTP 503", 503) : undefined) });
      const { db, queue } = await start(musicbrainz.client);
      const mbid = randomUUID();
      await storeArtists(db, [{ mbid, requested: now }]);

      await queue.warmNext(now);
      expect(await waiting(db)).toEqual([expect.objectContaining({ mbid, attempts: 1, runAfter: new Date(now.getTime() + 2 * SECOND) })]);

      expect(await queue.warmNext(new Date(now.getTime() + SECOND))).toBe(false);
      expect(await queue.warmNext(new Date(now.getTime() + 2 * SECOND))).toBe(true);

      expect(musicbrainz.calls).toHaveLength(2);
      expect(await waiting(db)).toEqual([]);
    });

    it("gives up on an artist after 5 tries", async () => {
      const musicbrainz = fakeMusicbrainz({ fail: () => new MusicbrainzError("artist lookup: HTTP 503", 503) });
      const { db, queue } = await start(musicbrainz.client);
      await storeArtists(db, [{ mbid: randomUUID(), requested: now }]);

      for (let minute = 0; minute < 6; minute++) await queue.warmNext(new Date(now.getTime() + minute * 60 * SECOND));

      expect(musicbrainz.calls).toHaveLength(5);
      expect(await waiting(db)).toEqual([]);
    });

    it("doesn't try again when retrying can't help", async () => {
      const musicbrainz = fakeMusicbrainz({ fail: () => new MusicbrainzError("artist lookup: HTTP 400, bad query", 400) });
      const { db, queue } = await start(musicbrainz.client);
      await storeArtists(db, [{ mbid: randomUUID(), requested: now }]);

      expect(await queue.warmNext(now)).toBe(true);

      expect(musicbrainz.calls).toHaveLength(1);
      expect(await waiting(db)).toEqual([]);
    });

    // Without SKIP LOCKED the second would still get the other artist, but only after waiting for
    // the first lookup to finish
    it("lets two workers look up different artists at the same time, without waiting for each other", async () => {
      const musicbrainz = fakeMusicbrainz({ slow: true });
      const { db, queue } = await start(musicbrainz.client);
      const mbids = [randomUUID(), randomUUID()];
      await storeArtists(db, mbids.map((mbid) => ({ mbid, requested: now })));

      await Promise.all([queue.warmNext(now), queue.warmNext(now)]);

      expect(musicbrainz.calls.flatMap((c) => c.mbids).sort()).toEqual([...mbids].sort());
      // The fake takes 100 ms an answer
      expect(Math.abs(musicbrainz.calls[1]!.at - musicbrainz.calls[0]!.at)).toBeLessThan(80);
    });

    it("calls MusicBrainz at most once a second while running, however many artists wait", async () => {
      const musicbrainz = fakeMusicbrainz();
      const { db, queue } = await start(musicbrainz.client);
      await storeArtists(db, [randomUUID(), randomUUID(), randomUUID(), randomUUID()].map((mbid) => ({ mbid, requested: new Date(Date.now() - HOUR) })));

      queue.start();
      await expect.poll(() => musicbrainz.calls.length, { timeout: 10_000 }).toBe(4);
      await queue.stop();

      const gaps = musicbrainz.calls.slice(1).map((call, i) => call.at - musicbrainz.calls[i]!.at);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1000);
    }, 15_000);
  });

  describe("refreshing stale artists", () => {
    it("asks for artists looked up over 30 days ago, oldest first, and leaves the rest", async () => {
      const { db, queue } = await start(fakeMusicbrainz().client);
      const [old, older, fresh, never] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      await storeArtists(db, [
        { mbid: old, infoFetchedAt: new Date(now.getTime() - 31 * DAY) },
        { mbid: older, infoFetchedAt: new Date(now.getTime() - 90 * DAY) },
        { mbid: fresh, infoFetchedAt: new Date(now.getTime() - 29 * DAY) },
        // Only in a similar list so far: looked up when a page needs it, not ahead of time
        { mbid: never, infoFetchedAt: null },
      ]);

      await queue.refreshStale(now);

      expect((await waiting(db)).map((r) => r.mbid).sort()).toEqual([old, older].sort());
    });

    it(`asks for at most ${REFRESH_BATCH} artists a round`, async () => {
      const { db, queue } = await start(fakeMusicbrainz().client);
      await storeArtists(
        db,
        Array.from({ length: REFRESH_BATCH + 5 }, (_, i) => ({ mbid: randomUUID(), infoFetchedAt: new Date(now.getTime() - (40 + i) * DAY) })),
      );

      await queue.refreshStale(now);

      expect(await waiting(db)).toHaveLength(REFRESH_BATCH);
    });

    it("leaves an artist already waiting as it is, with its tries and its turn", async () => {
      const { db, queue } = await start(fakeMusicbrainz().client);
      const mbid = randomUUID();
      const requested = new Date(now.getTime() - DAY);
      await storeArtists(db, [{ mbid, infoFetchedAt: new Date(now.getTime() - 40 * DAY), requested }]);
      await db.update(artistWarmRequests).set({ attempts: 2 });

      await queue.refreshStale(now);

      expect(await waiting(db)).toEqual([expect.objectContaining({ mbid, attempts: 2, requestedAt: requested })]);
    });

    // From the Part 5c review (S1): giving up deleted the row and left the artist the oldest stale
    // one, so every hourly refresh asked again (BullMQ had kept the failed job a week, blocking that)
    it("doesn't ask MusicBrainz every hour about an artist it gave up on", async () => {
      const musicbrainz = fakeMusicbrainz({ fail: () => new MusicbrainzError("artist lookup: HTTP 400", 400) });
      const { db, queue } = await start(musicbrainz.client);
      await storeArtists(db, [{ mbid: randomUUID(), infoFetchedAt: new Date(now.getTime() - 40 * DAY) }]);

      for (let hour = 0; hour < 24; hour++) {
        const at = new Date(now.getTime() + hour * HOUR);
        await queue.refreshStale(at);
        while (await queue.warmNext(at));
      }

      expect(musicbrainz.calls).toHaveLength(1);
    });

    // From the Part 4 review (S2): MusicBrainz answers 200 with no match for an artist merged or
    // deleted since it was stored, so nothing was written and it stayed the oldest, every hour
    it("tries an artist MusicBrainz no longer returns once, then moves on to the next stale ones", async () => {
      const musicbrainz = fakeMusicbrainz({ found: false });
      const { db, queue } = await start(musicbrainz.client);
      const gone = Array.from({ length: REFRESH_BATCH }, (_, i) => ({ mbid: randomUUID(), infoFetchedAt: new Date(now.getTime() - (90 + i) * DAY) }));
      const realStale = { mbid: randomUUID(), infoFetchedAt: new Date(now.getTime() - 31 * DAY) };
      await storeArtists(db, [...gone, realStale]);

      // Three hourly rounds, each followed by looking up everything it asked for
      const rounds: string[][] = [];
      for (let hour = 0; hour < 3; hour++) {
        const at = new Date(now.getTime() + hour * HOUR);
        await queue.refreshStale(at);
        rounds.push((await waiting(db)).map((r) => r.mbid));
        while (await queue.warmNext(at));
      }

      expect(rounds.map((r) => r.length)).toEqual([REFRESH_BATCH, 1, 0]);
      expect(rounds[1]).toEqual([realStale.mbid]);
      expect(musicbrainz.calls).toHaveLength(REFRESH_BATCH + 1);
      // Its stored name stays; it's tried again when 30 days have passed
      const [row] = await db.select().from(mbArtists).where(eq(mbArtists.mbid, gone[0]!.mbid));
      expect(row).toMatchObject({ name: "Artist 0" });
      expect(row!.infoFetchedAt!.getTime()).toBeGreaterThan(gone[0]!.infoFetchedAt.getTime());
    });
  });
});
