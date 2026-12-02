import { describe, expect, it } from "vitest";
import { USER_AGENT } from "../../shared/user-agent";
import badMbid from "./fixtures/similar-bad-mbid.json";
import noData from "./fixtures/similar-no-data.json";
import popularity from "./fixtures/popularity-three-artists.json";
import twoArtists from "./fixtures/similar-two-artists.json";
import { ListenbrainzError, createListenbrainzClient } from "./client";

const NUBYA_GARCIA = "42dd1862-7255-47ed-8584-651abce3bf53";
const JUNGLE = "6bbb3983-ce8a-4971-96e0-7cae73268fc4";
const SOMBR = "502cf908-9921-48bc-bf0e-265c881c0156";

function fakeFetch(status: number, body: unknown) {
  const requests: Request[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    requests.push(new Request(input, init));
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(text, { status });
  };
  return { fetch, requests };
}

// What Node's fetch throws when the other side drops the connection (seen live, 2026-12-02)
const dropped = () => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }) });

describe("getSimilar", () => {
  it("asks for every seed in one call and groups the answer by seed, best match first", async () => {
    const { fetch, requests } = fakeFetch(200, twoArtists.body);
    const client = createListenbrainzClient({ fetch });

    const similar = await client.getSimilar([NUBYA_GARCIA, JUNGLE]);

    expect(requests).toHaveLength(1);
    expect(new URL(requests[0]!.url).searchParams.getAll("artist_mbids")).toEqual([NUBYA_GARCIA, JUNGLE]);
    const nubya = similar.get(NUBYA_GARCIA)!;
    expect(nubya[0]).toEqual({ mbid: "90c07789-6d90-4b86-9780-0a954cc4469c", name: "Moses Boyd", disambiguation: null, score: 376 });
    expect(nubya.map((a) => a.score)).toEqual([...nubya.map((a) => a.score)].sort((a, b) => b - a));
    expect(similar.get(JUNGLE)!.length).toBeGreaterThan(0);
  });

  it("keeps MusicBrainz's disambiguation line, so same-name artists can be told apart", async () => {
    const { fetch } = fakeFetch(200, twoArtists.body);
    const client = createListenbrainzClient({ fetch });

    const nubya = (await client.getSimilar([NUBYA_GARCIA])).get(NUBYA_GARCIA)!;

    expect(nubya.find((a) => a.name === "Theon Cross")?.disambiguation).toBe("UK tubist / trombonist");
  });

  it("gives an empty list for an artist ListenBrainz has no similarity data for", async () => {
    const { fetch } = fakeFetch(200, noData.body);
    const client = createListenbrainzClient({ fetch });

    const similar = await client.getSimilar([SOMBR]);

    expect(similar.get(SOMBR)).toEqual([]);
  });

  it("makes no call when there are no seeds", async () => {
    const { fetch, requests } = fakeFetch(200, []);
    const client = createListenbrainzClient({ fetch });

    expect((await client.getSimilar([])).size).toBe(0);
    expect(requests).toHaveLength(0);
  });

  it("throws ListenbrainzError with the status for an HTML error page", async () => {
    const { fetch } = fakeFetch(badMbid.status, badMbid.body);
    const client = createListenbrainzClient({ fetch });

    const err = await client.getSimilar(["00000000-0000-4000-8000-000000000000"]).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ListenbrainzError);
    expect(err).toMatchObject({ status: 400 });
  });
});

describe("getPopularity", () => {
  it("posts every MBID in one call and returns listeners per MBID", async () => {
    const { fetch, requests } = fakeFetch(200, popularity.body);
    const client = createListenbrainzClient({ fetch });

    const counts = await client.getPopularity([NUBYA_GARCIA, JUNGLE, SOMBR]);

    expect(requests).toHaveLength(1);
    expect(requests[0]!.method).toBe("POST");
    expect(await requests[0]!.json()).toEqual({ artist_mbids: [NUBYA_GARCIA, JUNGLE, SOMBR] });
    expect(counts.get(JUNGLE)).toEqual({ listeners: 12581, listens: 411814 });
  });

  it("treats missing counts as zero", async () => {
    const { fetch } = fakeFetch(200, [{ artist_mbid: SOMBR, total_listen_count: null, total_user_count: null }]);
    const client = createListenbrainzClient({ fetch });

    expect((await client.getPopularity([SOMBR])).get(SOMBR)).toEqual({ listeners: 0, listens: 0 });
  });

  it("throws ListenbrainzError on 429, keeping the status for the budget's back-off", async () => {
    const { fetch } = fakeFetch(429, { code: 429, error: "Too many requests" });
    const client = createListenbrainzClient({ fetch });

    const err = await client.getPopularity([JUNGLE]).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ListenbrainzError);
    expect(err).toMatchObject({ status: 429, message: expect.stringContaining("Too many requests") });
  });
});

it("sends the app's User-Agent, which ListenBrainz requires", async () => {
  const { fetch, requests } = fakeFetch(200, popularity.body);
  const client = createListenbrainzClient({ fetch });

  await client.getPopularity([JUNGLE]);

  expect(requests[0]!.headers.get("user-agent")).toBe(USER_AGENT);
});

describe("a dropped connection", () => {
  it("throws ListenbrainzError with the cause, so the route answers 502 and logs it", async () => {
    const client = createListenbrainzClient({ fetch: async () => Promise.reject(dropped()) });

    const err = await client.getSimilar(["00000000-0000-4000-8000-000000000000"]).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ListenbrainzError);
    expect(err).toMatchObject({ status: 0, message: expect.stringContaining("ECONNRESET") });
  });
});

