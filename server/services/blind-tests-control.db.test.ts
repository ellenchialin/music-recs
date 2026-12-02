import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { blindTestItems } from "../db/schema";
import type { ItunesSong } from "../itunes/schemas";
import { createBlindTest } from "./blind-tests";

const db = getDb();
const now = new Date("2026-11-09T12:00:00Z");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Found by the phase 6 review (E1, E2). The seed (1) is the famous Nirvana. MusicBrainz also has other artists called Nirvana tagged
// "rock" (20, 21) with no Apple Music link, so their songs are found by iTunes' name search, which
// knows one Nirvana: the seed's (iTunes artist 1). Everyone with an MBID-linked iTunes artist
// uses their own number as its ID
const artists: Record<number, { name: string; tags?: string[]; similar?: [number, number][]; itunes: number | null }> = {
  1: { name: "Nirvana", tags: ["rock", "grunge"], similar: [[3, 0.9], [4, 0.8], [5, 0.7]], itunes: 1 },
  3: { name: "Pearl Jam", itunes: 3 },
  4: { name: "Soundgarden", itunes: 4 },
  5: { name: "Alice in Chains", itunes: 5 },
  7: { name: "Oasis", itunes: 7 },
  20: { name: "Nirvana", itunes: null },
  21: { name: "Nirvana", itunes: null },
  // Two other same-name artists without links, both found by name search as iTunes artist 22
  22: { name: "Bush", itunes: null },
  23: { name: "Bush", itunes: null },
};
const ITUNES_BY_NAME: Record<string, number> = { Nirvana: 1, Bush: 22 };

function clients(chart: number[]) {
  const of = (mbid: string) => Object.entries(artists).find(([n]) => id(Number(n)) === mbid);
  const song = (n: number): ItunesSong => ({
    id: 1000 + n,
    name: `${artists[n]!.name} Hit`,
    artist: artists[n]!.name,
    artistId: n,
    album: null,
    previewUrl: `https://audio.example/${n}.m4a`,
    artworkUrl: null,
  });
  return {
    musicbrainz: {
      getArtists: async (mbids: string[]) =>
        new Map(
          mbids.flatMap((m) => {
            const f = of(m);
            return f ? [[m, { mbid: m, name: f[1].name, disambiguation: null, score: 100, tags: f[1].tags ?? [] }] as const] : [];
          }),
        ),
      getAppleMusicArtistId: async (mbid: string) => of(mbid)?.[1].itunes ?? null,
      searchByTag: async () =>
        chart.map((n) => ({ mbid: id(n), name: artists[n]!.name, disambiguation: null, score: 100, tags: ["rock"] })),
    },
    listenbrainz: {
      getSimilar: async (mbids: string[]) =>
        new Map(
          mbids.map((m) => [
            m,
            (artists[Number(of(m)?.[0])]?.similar ?? []).map(([n, score]) => ({ mbid: id(n), name: artists[n]!.name, disambiguation: null, score })),
          ]),
        ),
      getPopularity: async (mbids: string[]) => new Map(mbids.map((m) => [m, { listeners: 1000, listens: 1 }])),
    },
    itunes: {
      // iTunes knows a single "Nirvana" (the seed) and a single "Bush"
      searchArtists: async (term: string) => (ITUNES_BY_NAME[term] ? [{ id: ITUNES_BY_NAME[term], name: term, genre: "Rock" }] : []),
      lookupSongs: async (ids: number[]) => ids.map(song),
    },
  };
}

beforeEach(async () => {
  await db.execute(sql`truncate mb_artists, mb_tag_charts, visitors, rate_limits restart identity cascade`);
});

async function controlItems(chart: number[]) {
  // random 0.3: one recommended song, so both chart artists fill the control group
  const round = await createBlindTest({ db, now, random: () => 0.3, ...clients(chart) }, { visitorId: randomUUID(), seeds: [id(1)] });
  const items = await db.select().from(blindTestItems).where(eq(blindTestItems.testId, round.id));
  return { items, control: items.filter((i) => !i.isRecommended) };
}

describe("createBlindTest control group", () => {
  it("never plays the seed artist's own song as a control song", async () => {
    const { control } = await controlItems([20, 7, 22]);

    expect(control.map((i) => i.previewUrl)).not.toContain("https://audio.example/1.m4a");
    expect(control.map((i) => i.artist.toLowerCase())).not.toContain("nirvana");
  });

  it("never plays the same song twice in one round (two identical previews reveal they're both control)", async () => {
    const { items } = await controlItems([22, 23, 7]);

    expect(new Set(items.map((i) => i.previewUrl)).size).toBe(items.length);
  });
});
