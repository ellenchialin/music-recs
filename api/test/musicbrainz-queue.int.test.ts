import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Queue, QueueEvents } from "bullmq";
import { inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mbArtists } from "../../server/db/schema";
import { MusicbrainzError } from "../../server/musicbrainz/client";
import { AppModule } from "../src/app.module";
import { DB, type Db } from "../src/db/db.module";
import { MUSICBRAINZ, MUSICBRAINZ_QUEUE, MusicbrainzJobs } from "../src/musicbrainz/musicbrainz.module";

// The real queue (in Redis database 1, emptied before each test) and the real music_test database;
// only MusicBrainz is a fake, which records when it was called

type Call = { mbids: string[]; at: number };

function fakeMusicbrainz(fail?: (call: number) => Error | undefined) {
  const calls: Call[] = [];
  const client = {
    async getArtists(mbids: string[]) {
      calls.push({ mbids, at: Date.now() });
      const error = fail?.(calls.length);
      if (error) throw error;
      return new Map(mbids.map((mbid) => [mbid, { mbid, name: `Artist ${mbid.slice(0, 8)}`, disambiguation: null, score: 100, tags: ["rock"] }]));
    },
  };
  return { calls, client };
}

describe("the MusicBrainz queue", () => {
  let app: INestApplication | undefined;
  let events: QueueEvents | undefined;

  beforeEach(async () => {
    const queue = new Queue(MUSICBRAINZ_QUEUE, { connection: { url: process.env.REDIS_URL } });
    await queue.obliterate({ force: true });
    await queue.close();
  });

  afterEach(async () => {
    await events?.close();
    await app?.close();
  });

  async function start(musicbrainz: ReturnType<typeof fakeMusicbrainz>["client"]) {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(MUSICBRAINZ).useValue(musicbrainz).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    events = new QueueEvents(MUSICBRAINZ_QUEUE, { connection: { url: process.env.REDIS_URL } });
    await events.waitUntilReady();
    return { jobs: app.get(MusicbrainzJobs), db: app.get<Db>(DB) };
  }

  it("calls MusicBrainz at most once a second, however many artists are waiting", async () => {
    const musicbrainz = fakeMusicbrainz();
    const { jobs } = await start(musicbrainz.client);

    const added = await Promise.all([randomUUID(), randomUUID(), randomUUID(), randomUUID()].map((mbid) => jobs.warmArtist(mbid)));
    await Promise.all(added.map((job) => job.waitUntilFinished(events!, 10_000)));

    const gaps = musicbrainz.calls.slice(1).map((call, i) => call.at - musicbrainz.calls[i]!.at);
    expect(musicbrainz.calls).toHaveLength(4);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(990);
  }, 15_000);

  it("stores the artist in the cache the pages read from", async () => {
    const mbid = randomUUID();
    const { jobs, db } = await start(fakeMusicbrainz().client);

    await (await jobs.warmArtist(mbid)).waitUntilFinished(events!, 5_000);

    const rows = await db.select().from(mbArtists).where(inArray(mbArtists.mbid, [mbid]));
    expect(rows).toEqual([expect.objectContaining({ mbid, name: `Artist ${mbid.slice(0, 8)}`, tags: ["rock"] })]);
  });

  it("asks once for an artist that is asked for again while it waits", async () => {
    const mbid = randomUUID();
    const musicbrainz = fakeMusicbrainz();
    const { jobs } = await start(musicbrainz.client);

    const [first] = await Promise.all([jobs.warmArtist(mbid), jobs.warmArtist(mbid), jobs.warmArtist(mbid)]);
    await first.waitUntilFinished(events!, 5_000);

    expect(musicbrainz.calls).toEqual([expect.objectContaining({ mbids: [mbid] })]);
  });

  it("tries again a moment later when MusicBrainz answers 503", async () => {
    const mbid = randomUUID();
    const musicbrainz = fakeMusicbrainz((call) => (call === 1 ? new MusicbrainzError("artist lookup: HTTP 503", 503) : undefined));
    const { jobs, db } = await start(musicbrainz.client);

    await (await jobs.warmArtist(mbid)).waitUntilFinished(events!, 10_000);

    expect(musicbrainz.calls).toHaveLength(2);
    expect(musicbrainz.calls[1]!.at - musicbrainz.calls[0]!.at).toBeGreaterThanOrEqual(990);
    expect(await db.select().from(mbArtists).where(inArray(mbArtists.mbid, [mbid]))).toHaveLength(1);
  }, 15_000);

  it("doesn't try again when retrying can't help", async () => {
    const musicbrainz = fakeMusicbrainz(() => new MusicbrainzError("artist lookup: HTTP 400, bad query", 400));
    const { jobs } = await start(musicbrainz.client);

    const job = await jobs.warmArtist(randomUUID());

    await expect(job.waitUntilFinished(events!, 5_000)).rejects.toThrow(/HTTP 400/);
    expect(musicbrainz.calls).toHaveLength(1);
  });
});
