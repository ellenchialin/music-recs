import { describe, expect, it } from "vitest";
import type { RecommendationsResult } from "~~/shared/types/recommendations";
import { MAX_EXPLORE_DEPTH, backTo, canExplore, excludedFor, exploreFrom, type Trail } from "./explore-trail";

const result = (...artists: string[]): RecommendationsResult => ({
  algoVersion: "v2",
  popularity: "balanced",
  seeds: [],
  recommendations: artists.map((artist) => ({
    artist,
    mbid: `mbid-${artist}`,
    score: 0.1,
    sources: [],
    track: null,
    preview: { status: "unavailable" },
  })),
});

const ref = (name: string) => ({ name, mbid: `mbid-${name}` });

// Level 0 comes from the user's seeds, so artist is null
const root: Trail = [{ artist: null, result: result("Pond", "GUM", "Khruangbin"), index: 0 }];

describe("explore trail", () => {
  it("allows exploring three levels deep", () => {
    expect(MAX_EXPLORE_DEPTH).toBe(3);
    let trail = root;
    for (const artist of ["Pond", "GUM", "Temples"]) {
      expect(canExplore(trail)).toBe(true);
      trail = exploreFrom(trail, ref(artist), result(`${artist} friend`));
    }
    expect(trail).toHaveLength(4);
    expect(canExplore(trail)).toBe(false);
  });

  it("adds a level without changing the earlier ones", () => {
    const viewing: Trail = [{ ...root[0]!, index: 2 }];
    const trail = exploreFrom(viewing, ref("Khruangbin"), result("Bonobo", "Thievery Corporation"));
    expect(trail.map((l) => [l.artist?.name ?? null, l.index])).toEqual([
      [null, 2],
      ["Khruangbin", 0],
    ]);
    expect(viewing).toHaveLength(1);
  });

  // By MBID: the next level is asked with them
  it("excludes the seeds and every record shown so far, once each", () => {
    const trail = exploreFrom(root, ref("Pond"), result("Temples", "GUM", "Mink Mussel Creek"));
    expect(excludedFor(trail, [ref("Tame Impala"), ref("Kokoroko")])).toEqual(
      ["Tame Impala", "Kokoroko", "Pond", "GUM", "Khruangbin", "Temples", "Mink Mussel Creek"].map((n) => `mbid-${n}`),
    );
  });

  it("goes back to a level and keeps where the visitor was", () => {
    const viewing: Trail = [{ ...root[0]!, index: 1 }];
    const deep = exploreFrom(exploreFrom(viewing, ref("GUM"), result("A")), ref("A"), result("B"));
    const back = backTo(deep, 0);
    expect(back).toHaveLength(1);
    expect(back[0]!.index).toBe(1);
  });
});
