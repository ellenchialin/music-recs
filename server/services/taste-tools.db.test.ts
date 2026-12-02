import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import type { ListenbrainzClient } from "../listenbrainz/client";
import type { MusicbrainzClient } from "../musicbrainz/client";
import type { MusicbrainzArtist } from "../musicbrainz/schemas";
import { runTasteTool } from "./taste-tools";

const db = getDb();
const now = new Date("2026-11-18T12:00:00Z");

// Readable fake MBIDs: id(1) = 00000000-0000-4000-8000-000000000001
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TAME = id(1);
const artist = (n: number, name: string, tags: string[] = [], disambiguation: string | null = null): MusicbrainzArtist => ({
  mbid: id(n),
  name,
  disambiguation,
  score: 100,
  tags,
});

// Tame Impala with tags and three similar artists; a "jazz" chart; search finds Tame Impala.
// Counts calls, to show lookups go through the cache
const tame = artist(1, "Tame Impala", ["psychedelic", "dreamy", "indie", "rock", "australian", "pop", "synth"], "Australian psychedelic band");
const calls = { getArtists: 0, getSimilar: 0 };
const musicbrainz: Pick<MusicbrainzClient, "searchArtists" | "getArtists" | "searchByTag"> = {
  searchArtists: async (q) => (q.toLowerCase().includes("tame") ? [tame] : []),
  getArtists: async (mbids) => {
    calls.getArtists++;
    return new Map(mbids.includes(TAME) ? [[TAME, tame]] : []);
  },
  searchByTag: async () => [artist(5, "Kamasi Washington", ["jazz"]), artist(6, "Nubya Garcia", ["jazz"])],
};
const listenbrainz: Pick<ListenbrainzClient, "getSimilar" | "getPopularity"> = {
  getSimilar: async () => {
    calls.getSimilar++;
    return new Map([
      [
        TAME,
        [
          { mbid: id(2), name: "Pond", disambiguation: null, score: 100 },
          { mbid: id(3), name: "MGMT", disambiguation: null, score: 80 },
          { mbid: id(4), name: "GUM", disambiguation: "Jay Watson", score: 60 },
        ],
      ],
    ]);
  },
  getPopularity: async (mbids) => new Map(mbids.filter((m) => m === TAME).map((m) => [m, { listeners: 8_500_000, listens: 1 }])),
};
const deps = { db, musicbrainz, listenbrainz, now };

beforeEach(async () => {
  await db.execute(sql`truncate mb_artists, mb_tag_charts cascade`);
  calls.getArtists = 0;
  calls.getSimilar = 0;
});

describe("runTasteTool", () => {
  // The disambiguation tells same-name artists apart; the mbid is what the other tools take
  it("searches artists by name, with their MBIDs", async () => {
    const out = await runTasteTool(deps, "search_artists", { query: "tame imp" });

    expect(out.result).toEqual({
      artists: [{ name: "Tame Impala", mbid: TAME, disambiguation: "Australian psychedelic band", listeners: 8_500_000 }],
    });
    expect(out.summary).toBe("1 found");
    expect(out.artists).toEqual([{ mbid: TAME, name: "Tame Impala" }]);
  });

  it("looks up an artist's tags and listeners by MBID, through the cache", async () => {
    const out = await runTasteTool(deps, "get_artist", { mbid: TAME, name: "Tame Impala" });
    await runTasteTool(deps, "get_artist", { mbid: TAME.toUpperCase(), name: "Tame Impala" });

    expect(out.result).toEqual({
      name: "Tame Impala",
      mbid: TAME,
      disambiguation: "Australian psychedelic band",
      listeners: 8_500_000,
      tags: ["psychedelic", "dreamy", "indie", "rock", "australian", "pop"],
    });
    expect(out.summary).toBe("psychedelic, dreamy, indie · 8.5M listeners");
    expect(out.artists).toEqual([{ mbid: TAME, name: "Tame Impala" }]);
    expect(calls.getArtists).toBe(1);
  });

  // A wrong MBID is an answer the model can act on, not a failed step
  it("says when MusicBrainz doesn't know an MBID, or it isn't one", async () => {
    for (const mbid of [id(99), "tame-impala"]) {
      const out = await runTasteTool(deps, "get_artist", { mbid, name: "Nobody Here" });

      expect(out.result).toEqual({ error: `No artist with mbid ${mbid}. Use an mbid a lookup returned.` });
      expect(out.summary).toBe("Not found");
      expect(out.artists).toEqual([]);
    }
  });

  it("finds similar artists, most similar first", async () => {
    const out = await runTasteTool(deps, "get_similar_artists", { mbid: TAME, name: "Tame Impala" });

    expect(out.result).toEqual({
      artist: { name: "Tame Impala", mbid: TAME },
      similar: [
        { name: "Pond", mbid: id(2) },
        { name: "MGMT", mbid: id(3) },
        { name: "GUM", mbid: id(4), disambiguation: "Jay Watson" },
      ],
    });
    expect(out.summary).toBe("3 found");
    expect(out.artists.map((a) => a.name)).toEqual(["Tame Impala", "Pond", "MGMT", "GUM"]);
  });

  it("finds a genre's top artists", async () => {
    const out = await runTasteTool(deps, "get_top_artists_for_tag", { tag: "jazz" });

    expect(out.result).toEqual({
      tag: "jazz",
      artists: [
        { name: "Kamasi Washington", mbid: id(5) },
        { name: "Nubya Garcia", mbid: id(6) },
      ],
    });
    expect(out.summary).toBe("2 found");
    expect(out.artists).toEqual([
      { mbid: id(5), name: "Kamasi Washington" },
      { mbid: id(6), name: "Nubya Garcia" },
    ]);
  });

  it("refuses a tool it doesn't have, or input without what it needs", async () => {
    await expect(runTasteTool(deps, "delete_everything", {})).rejects.toThrow(/Unknown tool/);
    await expect(runTasteTool(deps, "get_artist", {})).rejects.toThrow();
  });
});
