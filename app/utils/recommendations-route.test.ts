import { describe, expect, it } from "vitest";
import { resultsLocation, tasteCheckLocation, homeLocation, parseRecommendationsQuery, recommendationsLocation, seedsLabel } from "./recommendations-route";

// Readable fake MBIDs: id(1) = 00000000-0000-4000-8000-000000000001
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const a = (name: string, n: number | null = null) => ({ name, mbid: n === null ? null : id(n) });

describe("parseRecommendationsQuery", () => {
  it("pairs each seed name with its MBID, and each explored name with its own", () => {
    expect(parseRecommendationsQuery({ seed: "Tame Impala", mbid: id(1) })).toEqual({
      seeds: [a("Tame Impala", 1)],
      explore: [],
      popularity: "balanced",
    });
    expect(
      parseRecommendationsQuery({ seed: ["Tame Impala", "Kokoroko"], mbid: [id(1), id(2)], explore: ["Pond", "GUM"], exploreMbid: [id(3), id(4)] }),
    ).toEqual({ seeds: [a("Tame Impala", 1), a("Kokoroko", 2)], explore: [a("Pond", 3), a("GUM", 4)], popularity: "balanced" });
  });

  // Links shared before v3; the page asks which artist each name meant
  it("reads seeds without MBIDs as names still to resolve", () => {
    expect(parseRecommendationsQuery({ seed: ["Jungle", "Kokoroko"], mbid: ["", id(2)] })?.seeds).toEqual([a("Jungle"), a("Kokoroko", 2)]);
    expect(parseRecommendationsQuery({ seed: "Jungle" })?.seeds).toEqual([a("Jungle")]);
    expect(parseRecommendationsQuery({ seed: "Jungle", mbid: "not-an-mbid" })?.seeds).toEqual([a("Jungle")]);
  });

  it("stops the explore path at the first level without an MBID", () => {
    expect(parseRecommendationsQuery({ seed: "A", mbid: id(1), explore: ["Pond", "GUM"], exploreMbid: [id(3)] })?.explore).toEqual([
      a("Pond", 3),
    ]);
  });

  it("cleans up hand-edited seeds: blanks, and the same artist twice", () => {
    const parsed = parseRecommendationsQuery({ seed: [" Tame Impala ", "", "Tame Impala", "tame impala", "Kokoroko"], mbid: [id(1), "", id(1), "", ""] });
    expect(parsed?.seeds).toEqual([a("Tame Impala", 1), a("tame impala"), a("Kokoroko")]);
  });

  it("keeps two same-name seeds that are different artists", () => {
    expect(parseRecommendationsQuery({ seed: ["Steve Lacy", "Steve Lacy"], mbid: [id(1), id(2)] })?.seeds).toHaveLength(2);
  });

  it("returns null without any seed", () => {
    expect(parseRecommendationsQuery({})).toBeNull();
    expect(parseRecommendationsQuery({ seed: "  " })).toBeNull();
  });

  it("keeps at most three seeds and three explored levels", () => {
    const parsed = parseRecommendationsQuery({
      seed: ["A", "B", "C", "D"],
      mbid: [id(1), id(2), id(3), id(4)],
      explore: ["E", "F", "G", "H"],
      exploreMbid: [id(5), id(6), id(7), id(8)],
    });
    expect(parsed?.seeds.map((s) => s.name)).toEqual(["A", "B", "C"]);
    expect(parsed?.explore.map((s) => s.name)).toEqual(["E", "F", "G"]);
  });

  it("reads the slider setting and ignores anything it doesn't know", () => {
    expect(parseRecommendationsQuery({ seed: "A", popularity: "obscure" })?.popularity).toBe("obscure");
    expect(parseRecommendationsQuery({ seed: "A", popularity: "mainstream" })?.popularity).toBe("mainstream");
    expect(parseRecommendationsQuery({ seed: "A", popularity: "louder" })?.popularity).toBe("balanced");
    expect(parseRecommendationsQuery({ seed: "A", popularity: ["obscure", "mainstream"] })?.popularity).toBe("balanced");
  });
});

describe("links", () => {
  it("builds the recommendations location with names and MBIDs side by side", () => {
    expect(recommendationsLocation([a("Tame Impala", 1), a("Kokoroko", 2)])).toEqual({
      path: "/recommendations",
      query: { seed: ["Tame Impala", "Kokoroko"], mbid: [id(1), id(2)] },
    });
    expect(recommendationsLocation([a("Tame Impala", 1)], [a("Pond", 3)])).toEqual({
      path: "/recommendations",
      query: { seed: ["Tame Impala"], mbid: [id(1)], explore: ["Pond"], exploreMbid: [id(3)] },
    });
  });

  it("keeps a blank in place of a missing MBID, and leaves mbid out when there are none", () => {
    expect(recommendationsLocation([a("Jungle"), a("Kokoroko", 2)])).toMatchObject({ query: { seed: ["Jungle", "Kokoroko"], mbid: ["", id(2)] } });
    expect(recommendationsLocation([a("Jungle")])).toEqual({ path: "/recommendations", query: { seed: ["Jungle"] } });
  });

  it("reads back what it builds", () => {
    const seeds = [a("Jungle"), a("Kokoroko", 2)];
    const explore = [a("Pond", 3)];
    const location = recommendationsLocation(seeds, explore, "obscure") as { query: Record<string, string | string[]> };
    expect(parseRecommendationsQuery(location.query)).toEqual({ seeds, explore, popularity: "obscure" });
  });

  it("adds the slider setting to links only when it's off the middle", () => {
    expect(recommendationsLocation([a("A", 1)], [], "obscure")).toEqual({
      path: "/recommendations",
      query: { seed: ["A"], mbid: [id(1)], popularity: "obscure" },
    });
    expect(recommendationsLocation([a("A", 1)], [], "balanced")).toEqual({ path: "/recommendations", query: { seed: ["A"], mbid: [id(1)] } });
    expect(tasteCheckLocation([a("A", 1)], "mainstream")).toEqual({ path: "/taste-check", query: { seed: ["A"], mbid: [id(1)], popularity: "mainstream" } });
    expect(tasteCheckLocation([a("A", 1)], "balanced")).toEqual({ path: "/taste-check", query: { seed: ["A"], mbid: [id(1)] } });
  });

  // So the results page can lead back to the visitor's own recommendations
  it("builds the results location, with the seeds and setting when there are any", () => {
    expect(resultsLocation([a("A", 1), a("B", 2)], "obscure")).toEqual({
      path: "/stats",
      query: { seed: ["A", "B"], mbid: [id(1), id(2)], popularity: "obscure" },
    });
    expect(resultsLocation([])).toEqual({ path: "/stats", query: {} });
  });

  it("builds the home location with the seeds", () => {
    expect(homeLocation([a("Tame Impala", 1)])).toEqual({ path: "/", query: { seed: ["Tame Impala"], mbid: [id(1)] } });
  });

  it("labels the seeds for the breadcrumb", () => {
    expect(seedsLabel([a("Tame Impala", 1)])).toBe("Tame Impala");
    expect(seedsLabel([a("Tame Impala", 1), a("Kokoroko", 2), a("Pond")])).toBe("Tame Impala + Kokoroko + Pond");
  });
});
