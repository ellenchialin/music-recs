import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { mbArtists } from "../db/schema";
import byTag from "../musicbrainz/fixtures/artists-by-tag.json";
import { artistSearchResponse, type MusicbrainzArtist } from "../musicbrainz/schemas";
import { getGenreChart } from "./genre-charts";

const db = getDb();
const now = new Date("2026-12-03T12:00:00Z");
const later = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

// Recorded: MusicBrainz's artists tagged "spiritual jazz", ranked by tag match, not popularity
const tagged = artistSearchResponse.parse(byTag.body);

// Fakes that record every call. Listener counts make the last tagged artist the most listened
function fakes({ artists = tagged as MusicbrainzArtist[], failPopularity = false } = {}) {
  const calls: string[] = [];
  const listeners = new Map(artists.map((a, i) => [a.mbid, { listeners: (i + 1) * 100, listens: 1 }]));
  return {
    calls,
    deps: (at: Date) => ({
      db,
      now: at,
      musicbrainz: {
        searchByTag: async (tag: string, { limit = 50 } = {}) => {
          calls.push(`tag ${tag} ${limit}`);
          return artists;
        },
      },
      listenbrainz: {
        getPopularity: async (mbids: string[]) => {
          calls.push(`popularity ${mbids.length}`);
          if (failPopularity) throw new Error("ListenBrainz down");
          return new Map(mbids.flatMap((m) => (listeners.has(m) ? [[m, listeners.get(m)!] as const] : [])));
        },
      },
    }),
  };
}

beforeEach(async () => {
  await db.execute(sql`truncate mb_tag_charts, mb_artists cascade`);
});

describe("getGenreChart", () => {
  it("ranks the genre's artists by ListenBrainz listeners, most first", async () => {
    const f = fakes();

    const chart = await getGenreChart(f.deps(now), "spiritual jazz");

    expect(chart.map((a) => a.mbid)).toEqual([...tagged].reverse().map((a) => a.mbid));
    expect(chart[0]).toMatchObject({ name: tagged.at(-1)!.name, tags: tagged.at(-1)!.tags });
    expect(f.calls).toEqual(["tag spiritual jazz 50", `popularity ${tagged.length}`]);
  });

  // The song lookup chooses among same-name iTunes artists by these tags
  it("stores each artist with its tags, as a MusicBrainz lookup would", async () => {
    await getGenreChart(fakes().deps(now), "spiritual jazz");

    const [row] = await db.select().from(mbArtists).where(eq(mbArtists.mbid, tagged[0]!.mbid));
    expect(row).toMatchObject({ name: tagged[0]!.name, tags: tagged[0]!.tags, infoFetchedAt: now });
  });

  it("answers from the database for 30 days, whatever the case and outer spaces", async () => {
    await getGenreChart(fakes().deps(now), "spiritual jazz");
    const f = fakes();

    const chart = await getGenreChart(f.deps(later(29)), " Spiritual Jazz ");

    expect(f.calls).toEqual([]);
    expect(chart).toHaveLength(tagged.length);
    expect(chart[0]!.name).toBe(tagged.at(-1)!.name);
  });

  it("asks again after 30 days", async () => {
    await getGenreChart(fakes().deps(now), "spiritual jazz");
    const f = fakes();

    await getGenreChart(f.deps(later(31)), "spiritual jazz");

    expect(f.calls[0]).toBe("tag spiritual jazz 50");
  });

  // An empty chart can't fill a round, and stored it would fail that genre's rounds for a month
  it("doesn't store an empty chart", async () => {
    await getGenreChart(fakes({ artists: [] }).deps(now), "nothing here");
    const f = fakes();

    const chart = await getGenreChart(f.deps(later(1)), "nothing here");

    expect(f.calls[0]).toBe("tag nothing here 50");
    expect(chart).toHaveLength(tagged.length);
  });

  // Listeners only order the chart; MusicBrainz's order is still a fair genre list
  it("keeps MusicBrainz's order when ListenBrainz fails", async () => {
    const chart = await getGenreChart(fakes({ failPopularity: true }).deps(now), "spiritual jazz");

    expect(chart.map((a) => a.mbid)).toEqual(tagged.map((a) => a.mbid));
  });
});
