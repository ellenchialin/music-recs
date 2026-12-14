import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { ItunesError, type ItunesClient } from "../itunes/client";
import { ListenbrainzError, createListenbrainzClient } from "../listenbrainz/client";
import { createMusicbrainzClient } from "../musicbrainz/client";
import { budgetedListenbrainzFetch, budgetedMusicbrainzFetch, withItunesBudget } from "./external-budget";

const db = getDb();
const at = (iso: string) => new Date(`2026-11-09T${iso}Z`);

beforeEach(async () => {
  await db.execute(sql`truncate rate_limits`);
});

function fakeItunes(fail?: ItunesError) {
  const calls: string[] = [];
  const client: Pick<ItunesClient, "searchTracks"> = {
    searchTracks: async (term) => {
      calls.push(term);
      if (fail) throw fail;
      return [];
    },
  };
  return { client, calls };
}

// A site-wide cap, so no number of visitors can push us past iTunes' limits
describe("withItunesBudget", () => {
  it("passes calls through until the site-wide budget is used up", async () => {
    let now = at("12:00:10");
    const { client, calls } = fakeItunes();
    const budgeted = withItunesBudget(client, { db, now: () => now, limit: 2 });

    await budgeted.searchTracks("a");
    await budgeted.searchTracks("b");
    await expect(budgeted.searchTracks("c")).rejects.toBeInstanceOf(ItunesError);
    expect(calls).toEqual(["a", "b"]);

    now = at("12:01:00");
    await budgeted.searchTracks("d");
    expect(calls).toEqual(["a", "b", "d"]);
  });

  // iTunes answering 403/429 means it's throttling us; keep away for a while instead of making it worse
  it("stops calling iTunes for five minutes after it throttles us", async () => {
    let now = at("12:00:10");
    const throttled = fakeItunes(new ItunesError("search: HTTP 403", 403));
    await expect(withItunesBudget(throttled.client, { db, now: () => now }).searchTracks("a")).rejects.toThrow();

    const { client, calls } = fakeItunes();
    const budgeted = withItunesBudget(client, { db, now: () => now });
    now = at("12:04:59");
    await expect(budgeted.searchTracks("b")).rejects.toBeInstanceOf(ItunesError);
    expect(calls).toEqual([]);

    now = at("12:05:11");
    await budgeted.searchTracks("c");
    expect(calls).toEqual(["c"]);
  });

  it("charges every iTunes method to the same budget", async () => {
    const now = at("12:00:10");
    const calls: string[] = [];
    const client = {
      searchTracks: async () => (calls.push("tracks"), []),
      searchArtists: async () => (calls.push("artists"), []),
      lookupSongs: async () => (calls.push("songs"), []),
    } as unknown as ItunesClient;
    const budgeted = withItunesBudget(client, { db, now: () => now, limit: 2 });

    await budgeted.searchArtists("Jungle");
    await budgeted.lookupSongs([825833522]);
    await expect(budgeted.searchTracks("a")).rejects.toBeInstanceOf(ItunesError);
    expect(calls).toEqual(["artists", "songs"]);
  });

  it("does not pause for other errors", async () => {
    const now = at("12:00:10");
    const broken = fakeItunes(new ItunesError("search: HTTP 500", 500));
    await expect(withItunesBudget(broken.client, { db, now: () => now }).searchTracks("a")).rejects.toThrow();

    const { client, calls } = fakeItunes();
    await withItunesBudget(client, { db, now: () => now }).searchTracks("b");
    expect(calls).toEqual(["b"]);
  });
});

const mbids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);

// A fetch that answers each request with the next status (the last one repeats) and counts
// requests. Status 0 is a dropped connection: fetch rejects, as Node's does on ECONNRESET
function upstream(body: unknown, ...statuses: number[]) {
  let calls = 0;
  const fetch = async () => {
    const status = statuses[Math.min(calls++, statuses.length - 1)] ?? 200;
    if (status === 0) {
      throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }) });
    }
    return new Response(JSON.stringify(body), { status });
  };
  return { fetch, calls: () => calls };
}

const noWait = async () => {};

// An upstream that never answers, until the request is cancelled
function silent() {
  let calls = 0;
  const signals: (AbortSignal | undefined)[] = [];
  const fetch = (_input: string | URL | Request, init?: RequestInit) => {
    calls++;
    signals.push(init?.signal ?? undefined);
    return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
  };
  return { fetch, calls: () => calls, signals };
}

// The budget is charged per request sent upstream, not per method: one getArtists or getPopularity
// call sends a request per batch of 100
describe("budgetedMusicbrainzFetch", () => {
  const musicbrainz = (fake: ReturnType<typeof upstream>, deps: { limit?: number; sleep?: (ms: number) => Promise<void> } = {}) =>
    createMusicbrainzClient({ fetch: budgetedMusicbrainzFetch({ db, now: () => at("12:00:10"), fetch: fake.fetch, sleep: noWait, ...deps }) });

  it("allows 60 requests a minute across the site, then rejects with a MusicbrainzError", async () => {
    const fake = upstream({ artists: [] }, 200);
    const client = musicbrainz(fake);

    for (let i = 0; i < 60; i++) await client.searchArtists("jungle");
    await expect(client.searchArtists("jungle")).rejects.toMatchObject({ name: "MusicbrainzError", status: 429 });
    expect(fake.calls()).toBe(60);
  });

  it("charges every batch of a large lookup", async () => {
    const fake = upstream({ artists: [] }, 200);

    await expect(musicbrainz(fake, { limit: 1 }).getArtists(mbids(250))).rejects.toMatchObject({ status: 429 });
    expect(fake.calls()).toBe(1);
  });

  // MusicBrainz answers 503 when its 1-a-second limit is hit, often from shared IPs; a second later
  // it usually answers
  it("retries a request once after a second when MusicBrainz answers 503", async () => {
    const waits: number[] = [];
    const fake = upstream({ artists: [] }, 503, 200);
    const client = musicbrainz(fake, { sleep: async (ms) => void waits.push(ms) });

    await expect(client.searchArtists("jungle")).resolves.toEqual([]);
    expect(fake.calls()).toBe(2);
    expect(waits).toEqual([1000]);
  });

  it("resends only the batch that got 503, not the ones that already succeeded", async () => {
    const fake = upstream({ artists: [] }, 200, 503, 200);

    await musicbrainz(fake).getArtists(mbids(150));
    expect(fake.calls()).toBe(3);
  });

  it("gives up after the retry also gets 503", async () => {
    const fake = upstream({ artists: [] }, 503);

    await expect(musicbrainz(fake).searchArtists("jungle")).rejects.toMatchObject({ status: 503 });
    expect(fake.calls()).toBe(2);
  });

  it("charges the retry to the budget", async () => {
    const fake = upstream({ artists: [] }, 503, 200);

    await expect(musicbrainz(fake, { limit: 1 }).searchArtists("jungle")).rejects.toMatchObject({ status: 429 });
    expect(fake.calls()).toBe(1);
  });

  it("does not retry other errors", async () => {
    const fake = upstream({ error: "Invalid query" }, 400);

    await expect(musicbrainz(fake).searchArtists("jungle")).rejects.toMatchObject({ status: 400 });
    expect(fake.calls()).toBe(1);
  });

  // A pooled connection the other side already closed; a fresh one usually works at once
  it("resends a request once, without waiting, when the connection is dropped", async () => {
    const waits: number[] = [];
    const fake = upstream({ artists: [] }, 0, 200);

    await expect(musicbrainz(fake, { sleep: async (ms) => void waits.push(ms) }).searchArtists("jungle")).resolves.toEqual([]);
    expect(fake.calls()).toBe(2);
    expect(waits).toEqual([]);
  });

  // A hung connection otherwise waits until the hosting platform stops the function, and the
  // search box waits with it (smoke test, 2026-12-14)
  it("gives up on a request MusicBrainz doesn't answer, without resending it", async () => {
    const fake = silent();
    const client = createMusicbrainzClient({
      fetch: budgetedMusicbrainzFetch({ db, now: () => at("12:00:10"), fetch: fake.fetch, sleep: noWait, timeoutMs: 50 }),
    });

    await expect(client.searchArtists("jungle")).rejects.toMatchObject({ name: "MusicbrainzError", status: 0 });
    expect(fake.calls()).toBe(1);
  });

  it("gives every request five seconds by default", async () => {
    const fake = upstream({ artists: [] }, 200);
    const signals: (AbortSignal | null | undefined)[] = [];
    const watching = async (input: string | URL | Request, init?: RequestInit) => {
      signals.push(init?.signal);
      return fake.fetch();
    };
    const timeouts: number[] = [];
    const original = AbortSignal.timeout;
    AbortSignal.timeout = (ms: number) => (timeouts.push(ms), original.call(AbortSignal, ms));
    try {
      await createMusicbrainzClient({ fetch: budgetedMusicbrainzFetch({ db, now: () => at("12:00:10"), fetch: watching, sleep: noWait }) }).searchArtists("jungle");
    } finally {
      AbortSignal.timeout = original;
    }

    expect(timeouts).toEqual([5000]);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
  });

  it("gives up with a MusicbrainzError after the second connection is dropped too", async () => {
    const fake = upstream({ artists: [] }, 0);

    await expect(musicbrainz(fake).searchArtists("jungle")).rejects.toMatchObject({ name: "MusicbrainzError", status: 0 });
    expect(fake.calls()).toBe(2);
  });
});

describe("budgetedListenbrainzFetch", () => {
  const listenbrainz = (fake: ReturnType<typeof upstream>, limit?: number) =>
    createListenbrainzClient({ fetch: budgetedListenbrainzFetch({ db, now: () => at("12:00:10"), fetch: fake.fetch, limit }) });

  it("charges every batch of a large popularity lookup", async () => {
    const fake = upstream([], 200);

    await expect(listenbrainz(fake, 1).getPopularity(mbids(250))).rejects.toBeInstanceOf(ListenbrainzError);
    expect(fake.calls()).toBe(1);
  });

  it("resends a request once when the connection is dropped", async () => {
    const fake = upstream([], 0, 200);

    await expect(listenbrainz(fake).getSimilar(["00000000-0000-4000-8000-000000000000"])).resolves.toBeInstanceOf(Map);
    expect(fake.calls()).toBe(2);
  });

  it("gives up on a request ListenBrainz doesn't answer", async () => {
    const fake = silent();
    const client = createListenbrainzClient({ fetch: budgetedListenbrainzFetch({ db, now: () => at("12:00:10"), fetch: fake.fetch, timeoutMs: 50 }) });

    await expect(client.getPopularity(mbids(1))).rejects.toBeInstanceOf(ListenbrainzError);
    expect(fake.calls()).toBe(1);
  });

  it("has a budget of its own, apart from MusicBrainz's", async () => {
    const mb = upstream({ artists: [] }, 200);
    await createMusicbrainzClient({
      fetch: budgetedMusicbrainzFetch({ db, now: () => at("12:00:10"), fetch: mb.fetch, limit: 1 }),
    }).searchArtists("jungle");

    const lb = upstream([], 200);
    await listenbrainz(lb, 1).getPopularity(mbids(1));
    expect(lb.calls()).toBe(1);
  });
});
