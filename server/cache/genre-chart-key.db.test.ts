import { sql } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { getDb } from "../db/client";
import type { MusicbrainzArtist } from "../musicbrainz/schemas";
import { runTasteTool } from "../services/taste-tools";
import { isMusicbrainzGenre } from "../utils/blind-test";
import { getGenreChart } from "./genre-charts";

// Found by the phase 6 review (S1): the By vibe agent may pass any tag spelling to
// get_top_artists_for_tag, and charts were cached for 30 days under tagKey(), which drops
// punctuation and spaces. MusicBrainz's tag search is literal, so "RB" and "r&b" are different
// searches and must be different charts

const db = getDb();
const now = new Date("2026-12-03T12:00:00Z");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const artist = (n: number, name: string, tags: string[]): MusicbrainzArtist => ({ mbid: id(n), name, disambiguation: null, score: 100, tags });

// MusicBrainz answers literally: one stray artist for "RB", a real chart for "r&b"
const searched: string[] = [];
const musicbrainz = {
  searchArtists: async () => [],
  getArtists: async () => new Map(),
  searchByTag: async (tag: string) => {
    searched.push(tag);
    return tag === "r&b" ? Array.from({ length: 40 }, (_, i) => artist(100 + i, `R&B ${i}`, ["r&b"])) : [artist(1, "Stray", ["rb"])];
  },
};
const listenbrainz = { getSimilar: async () => new Map(), getPopularity: async () => new Map() };
const deps = { db, musicbrainz, listenbrainz, now };

beforeEach(async () => {
  await db.execute(sql`truncate mb_tag_charts, mb_artists cascade`);
  searched.length = 0;
});

it("a tag spelling the agent chooses does not replace a Taste Check genre's chart", async () => {
  expect(isMusicbrainzGenre("r&b")).toBe(true);

  // One By vibe run (description: "...use get_top_artists_for_tag with tag RB")
  await runTasteTool(deps, "get_top_artists_for_tag", { tag: "RB" });

  // A later Taste Check round whose seeds share the genre "r&b"
  const chart = await getGenreChart(deps, "r&b");

  expect(searched).toEqual(["rb", "r&b"]);
  expect(chart.length).toBeGreaterThanOrEqual(40);
});
