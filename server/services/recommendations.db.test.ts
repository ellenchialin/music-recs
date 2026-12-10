import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { mbArtists } from "../db/schema";
import { ItunesError } from "../itunes/client";
import { MusicbrainzError } from "../musicbrainz/client";
import type { ItunesSong } from "../itunes/schemas";
import { SeedNotFoundError, getRecommendations, streamPreviews, type PreviewEvent } from "./recommendations";

const db = getDb();
const now = new Date("2026-12-03T12:00:00Z");

// Readable fake MBIDs: id(1) = 00000000-0000-4000-8000-000000000001
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type FakeArtist = {
  name: string;
  tags?: string[];
  similar?: [number, number][];
  listeners?: number;
  song?: "found" | "none" | "error";
  linkFails?: boolean;
  // MusicBrainz has no Apple Music link for this artist
  noLink?: boolean;
};

// A fake world every fake client answers from, keyed by MBID number; each call is recorded
function fakeWorld(artists: Record<number, FakeArtist>) {
  const calls: string[] = [];
  const byMbid = new Map(Object.entries(artists).map(([n, a]) => [id(Number(n)), { ...a, n: Number(n) }]));
  const songFor = (n: number): ItunesSong => ({
    id: 1000 + n,
    name: `${byMbid.get(id(n))!.name} Hit`,
    artist: byMbid.get(id(n))!.name,
    artistId: n,
    album: null,
    previewUrl: `https://audio.example/${n}.m4a`,
    artworkUrl: "https://art.example/600x600bb.jpg",
  });

  return {
    calls,
    deps: {
      db,
      now,
      musicbrainz: {
        getArtists: async (mbids: string[]) => {
          calls.push(`mb artists ${mbids.length}`);
          return new Map(
            mbids.flatMap((m) => {
              const a = byMbid.get(m);
              return a ? [[m, { mbid: m, name: a.name, disambiguation: null, score: 100, tags: a.tags ?? [] }] as const] : [];
            }),
          );
        },
        // The iTunes artist ID is the fake artist's number
        getAppleMusicArtistId: async (mbid: string) => {
          calls.push("mb apple");
          if (byMbid.get(mbid)?.linkFails) throw new Error("MusicBrainz 503");
          if (byMbid.get(mbid)?.noLink) return null;
          return byMbid.get(mbid)?.n ?? null;
        },
      },
      listenbrainz: {
        getSimilar: async (mbids: string[]) => {
          calls.push(`lb similar ${mbids.length}`);
          return new Map(
            mbids.map((m) => [
              m,
              (byMbid.get(m)?.similar ?? []).map(([n, score]) => ({ mbid: id(n), name: byMbid.get(id(n))!.name, disambiguation: null, score })),
            ]),
          );
        },
        getPopularity: async (mbids: string[]) => {
          calls.push(`lb popularity ${mbids.length}`);
          return new Map(mbids.map((m) => [m, { listeners: byMbid.get(m)?.listeners ?? 0, listens: 0 }]));
        },
      },
      itunes: {
        searchArtists: async () => {
          calls.push("itunes artists");
          return [];
        },
        // Like iTunes: one request for several artists; a failing artist fails the whole request
        lookupSongs: async (artistIds: number[]) => {
          calls.push(`itunes songs ${artistIds.length}`);
          const modes = artistIds.map((n) => byMbid.get(id(n))?.song ?? "found");
          if (modes.includes("error")) throw new ItunesError("song lookup: HTTP 503", 503);
          return artistIds.filter((_, i) => modes[i] === "found").map(songFor);
        },
      },
    },
  };
}

// Tame Impala (1) and Kokoroko (2) as seeds; both are similar to Khruangbin (5)
const world = (extra: Record<number, FakeArtist> = {}) =>
  fakeWorld({
    1: { name: "Tame Impala", similar: [[3, 90], [5, 50], [4, 60]] },
    2: { name: "Kokoroko", similar: [[6, 80], [5, 40]] },
    3: { name: "Pond", listeners: 10 },
    4: { name: "MGMT", listeners: 5000 },
    5: { name: "Khruangbin", listeners: 3000 },
    6: { name: "Ezra Collective", listeners: 800 },
    ...extra,
  });

beforeEach(async () => {
  await db.execute(sql`truncate mb_artists cascade`);
});

describe("getRecommendations", () => {
  it("merges the seeds' similar artists by MBID and labels the list v3", async () => {
    const w = world();

    const result = await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "cached" });

    expect(result.algoVersion).toBe("v3");
    expect(result.seeds).toEqual(["Tame Impala", "Kokoroko"]);
    expect(result.recommendations.map((r) => [r.artist, r.mbid])).toEqual([
      ["Khruangbin", id(5)],
      ["Ezra Collective", id(6)],
      ["Pond", id(3)],
      ["MGMT", id(4)],
    ]);
    expect(result.recommendations[0]!.sources).toEqual(["Tame Impala", "Kokoroko"]);
  });

  // Names are ambiguous: two artists called Steve Lacy stay two records
  it("keeps same-name artists apart", async () => {
    const w = fakeWorld({
      1: { name: "Thundercat", similar: [[7, 90]] },
      2: { name: "Don Cherry", similar: [[8, 90]] },
      7: { name: "Steve Lacy" },
      8: { name: "Steve Lacy" },
    });

    const result = await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "cached" });

    expect(result.recommendations.map((r) => r.mbid).sort()).toEqual([id(7), id(8)]);
  });

  it("never recommends a seed, and leaves out the MBIDs to exclude", async () => {
    const w = world({ 1: { name: "Tame Impala", similar: [[2, 99], [3, 90], [4, 60]] } });

    const result = await getRecommendations(w.deps, { seeds: [id(1)], exclude: [id(3)], previews: "cached" });

    expect(result.recommendations.map((r) => r.artist)).toEqual(["Kokoroko", "MGMT"]);
    const again = await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "cached" });
    expect(again.recommendations.map((r) => r.artist)).not.toContain("Kokoroko");
  });

  it("counts a seed entered twice once", async () => {
    const w = world();

    const result = await getRecommendations(w.deps, { seeds: [id(1), id(1)], previews: "cached" });

    expect(result.seeds).toEqual(["Tame Impala"]);
    expect(result.recommendations[0]!.sources).toEqual(["Tame Impala"]);
  });

  it("throws SeedNotFoundError for an MBID MusicBrainz doesn't know", async () => {
    const w = world();

    const error = await getRecommendations(w.deps, { seeds: [id(1), id(99)] }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SeedNotFoundError);
    expect(error).toMatchObject({ seed: id(99) });
  });

  // MusicBrainz answers 503 when it's busy (one request a second per IP, shared on Vercel). A seed
  // picked from type-ahead is already stored by name, and the list itself comes from ListenBrainz
  it("builds the list from the stored seed when MusicBrainz is busy", async () => {
    const w = world();
    await db.insert(mbArtists).values({ mbid: id(1), name: "Tame Impala", nameNorm: "tame impala" });
    w.deps.musicbrainz.getArtists = async () => {
      throw new MusicbrainzError("artist lookup: HTTP 503", 503);
    };

    const result = await getRecommendations(w.deps, { seeds: [id(1)], previews: "cached" });

    expect(result.seeds).toEqual(["Tame Impala"]);
    expect(result.recommendations.map((r) => r.artist)).toEqual(["Pond", "MGMT", "Khruangbin"]);
  });

  // No background job fills it in: the cache is read-through, and the busy answer leaves the seed
  // stale, so the next request that reads it asks MusicBrainz again
  it("looks a seed MusicBrainz was too busy for up again on the next request", async () => {
    const w = world({ 1: { name: "Tame Impala", tags: ["psychedelic rock"], similar: [[3, 90], [5, 50], [4, 60]] } });
    const answer = w.deps.musicbrainz.getArtists;
    await db.insert(mbArtists).values({ mbid: id(1), name: "Tame Impala", nameNorm: "tame impala" });
    w.deps.musicbrainz.getArtists = async () => {
      throw new MusicbrainzError("artist lookup: HTTP 503", 503);
    };
    await getRecommendations(w.deps, { seeds: [id(1)], previews: "cached" });

    w.deps.musicbrainz.getArtists = answer;
    await getRecommendations(w.deps, { seeds: [id(1)], previews: "cached" });

    const [seed] = await db.select().from(mbArtists).where(sql`${mbArtists.mbid} = ${id(1)}`);
    expect(seed).toMatchObject({ tags: ["psychedelic rock"], infoFetchedAt: now });
  });

  it("still fails when MusicBrainz is busy and a seed was never stored", async () => {
    const w = world();
    await db.insert(mbArtists).values({ mbid: id(1), name: "Tame Impala", nameNorm: "tame impala" });
    w.deps.musicbrainz.getArtists = async () => {
      throw new MusicbrainzError("artist lookup: HTTP 503", 503);
    };

    const error = await getRecommendations(w.deps, { seeds: [id(1), id(2)] }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MusicbrainzError);
    expect(error).toMatchObject({ status: 503 });
  });

  it("waits for each record's song when asked to", async () => {
    const w = world({ 6: { name: "Ezra Collective", song: "none" } });

    const result = await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "wait" });

    const khruangbin = result.recommendations.find((r) => r.artist === "Khruangbin")!;
    expect(khruangbin.track).toEqual({ title: "Khruangbin Hit", artworkUrl: "https://art.example/600x600bb.jpg" });
    expect(khruangbin.preview).toEqual({ status: "available", url: "https://audio.example/5.m4a" });
    expect(result.recommendations.find((r) => r.artist === "Ezra Collective")).toMatchObject({ track: null, preview: { status: "unavailable" } });
  });

  it("gives one record an error preview when its lookup fails, without failing the list", async () => {
    const w = world({ 3: { name: "Pond", linkFails: true } });

    const result = await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "wait" });

    expect(result.recommendations.find((r) => r.artist === "Pond")).toMatchObject({ track: null, preview: { status: "error" } });
    expect(result.recommendations.find((r) => r.artist === "MGMT")?.preview.status).toBe("available");
  });

  // Review S1: the site-wide iTunes budget is 20 a minute
  it("looks up every record's song in one iTunes request", async () => {
    const w = world();

    await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "wait" });

    expect(w.calls.filter((c) => c.startsWith("itunes"))).toEqual(["itunes songs 4"]);
  });

  it("answers with error previews when the song lookup fails, rather than failing the list", async () => {
    const w = world({ 3: { name: "Pond", song: "error" } });

    const result = await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "wait" });

    expect(result.recommendations.map((r) => r.preview.status)).toEqual(["error", "error", "error", "error"]);
  });

  it("answers with cached songs only, leaving the rest pending, when previews are 'cached'", async () => {
    const w = world();
    await getRecommendations(w.deps, { seeds: [id(1)], previews: "wait" });
    w.calls.length = 0;

    const result = await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "cached" });

    expect(result.recommendations.find((r) => r.artist === "Pond")?.preview.status).toBe("available");
    expect(result.recommendations.find((r) => r.artist === "Ezra Collective")?.preview).toEqual({ status: "pending" });
    expect(w.calls.filter((c) => c.startsWith("itunes") || c === "mb apple")).toEqual([]);
  });

  it("re-orders by ListenBrainz listeners off balanced, in one popularity call", async () => {
    const w = world();

    const mainstream = await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "cached", popularity: "mainstream" });

    expect(mainstream.popularity).toBe("mainstream");
    expect(mainstream.recommendations.map((r) => r.artist)).toEqual(["Khruangbin", "MGMT", "Ezra Collective", "Pond"]);
    expect(w.calls.filter((c) => c.startsWith("lb popularity"))).toEqual(["lb popularity 4"]);
  });

  it("keeps the similarity order when listener counts can't be fetched", async () => {
    const w = world();
    w.deps.listenbrainz.getPopularity = async () => {
      throw new Error("ListenBrainz down");
    };

    const result = await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "cached", popularity: "obscure" });

    expect(result.recommendations.map((r) => r.artist)).toEqual(["Khruangbin", "Ezra Collective", "Pond", "MGMT"]);
  });

  // Review E1: a round labelled "mainstream" must be ranked by popularity, or the per-setting
  // Taste Check stats pool similarity-ranked lists into it
  it("still re-orders by the cached listener counts when a new artist's lookup fails", async () => {
    const w = world({ 7: { name: "Mildlife", similar: [[8, 10]] }, 8: { name: "Parcels", listeners: 100 } });
    // Caches fresh counts for 3–6
    await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "cached", popularity: "mainstream" });
    w.deps.listenbrainz.getPopularity = async () => {
      throw new Error("ListenBrainz down");
    };

    // A third seed brings in Parcels, who has no count yet
    const mainstream = await getRecommendations(w.deps, { seeds: [id(1), id(2), id(7)], previews: "cached", popularity: "mainstream" });

    expect(mainstream.recommendations.map((r) => r.artist)).toEqual(["Khruangbin", "MGMT", "Ezra Collective", "Pond", "Parcels"]);
  });

  it("makes no MusicBrainz or ListenBrainz calls on a second request within 30 days", async () => {
    const w = world();
    await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "cached" });
    w.calls.length = 0;

    await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "cached" });

    expect(w.calls).toEqual([]);
  });
});

describe("streamPreviews", () => {
  // Fills mb_artists the way a list does, so the records are known
  async function listed(w: ReturnType<typeof world>) {
    await getRecommendations(w.deps, { seeds: [id(1), id(2)], previews: "cached" });
    w.calls.length = 0;
  }

  it("sends the nearest records' previews first, then the rest, then done", async () => {
    const w = world();
    await listed(w);
    const events: PreviewEvent[] = [];

    await streamPreviews(w.deps, [id(5), id(6), id(3), id(4)], (e) => events.push(e));

    expect(events.map((e) => (e.type === "preview" ? `${e.mbid.slice(-1)} ${e.preview.status}` : e.type))).toEqual([
      "5 available",
      "6 available",
      "3 available",
      "4 available",
      "done",
    ]);
    expect(w.calls.filter((c) => c.startsWith("itunes"))).toEqual(["itunes songs 3", "itunes songs 1"]);
  });

  // Tags only help pick among same-name iTunes artists, which is needed only without a link
  it("asks MusicBrainz for tags only for records without an Apple Music link", async () => {
    const w = world({ 3: { name: "Pond", listeners: 10, noLink: true } });
    await listed(w);

    await streamPreviews(w.deps, [id(5), id(6), id(3)], () => {});

    expect(w.calls.filter((c) => c.startsWith("mb"))).toEqual(["mb apple", "mb apple", "mb apple", "mb artists 1"]);
  });

  it("answers an MBID we don't know with no preview, without calling anything", async () => {
    const w = world();
    const events: PreviewEvent[] = [];

    await streamPreviews(w.deps, [id(77)], (e) => events.push(e));

    expect(events).toEqual([{ type: "preview", mbid: id(77), track: null, preview: { status: "unavailable" } }, { type: "done" }]);
    expect(w.calls).toEqual([]);
  });

  it("stops sending once the visitor has left", async () => {
    const w = world();
    await listed(w);
    const left = new AbortController();
    const events: PreviewEvent[] = [];

    await streamPreviews(w.deps, [id(5), id(6), id(3), id(4)], (e) => (events.push(e), left.abort()), left.signal);

    expect(events).toHaveLength(1);
  });
});

