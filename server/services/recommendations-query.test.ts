import { describe, expect, it } from "vitest";
import { previewsQuery, reasonsQuery, recommendationsQuery } from "./recommendations-query";

// Readable fake MBIDs: id(1) = 00000000-0000-4000-8000-000000000001
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("recommendationsQuery", () => {
  it("turns one seed MBID into a list", () => {
    expect(recommendationsQuery.parse({ seed: id(1) })).toEqual({ seeds: [id(1)], exclude: [], popularity: "balanced" });
  });

  it("keeps several seeds in order, trimmed and lowercased", () => {
    expect(recommendationsQuery.parse({ seed: [` ${id(1)} `, id(2).toUpperCase()] }).seeds).toEqual([id(1), id(2)]);
  });

  it("accepts one to three seeds", () => {
    expect(recommendationsQuery.safeParse({}).success).toBe(false);
    expect(recommendationsQuery.safeParse({ seed: [id(1), id(2), id(3), id(4)] }).success).toBe(false);
    expect(recommendationsQuery.safeParse({ seed: [id(1), id(2), id(3)] }).success).toBe(true);
  });

  // Names are ambiguous; the page resolves them to MBIDs first
  it("rejects anything that isn't an MBID", () => {
    for (const seed of ["Tame Impala", "  ", "not-a-uuid", `${id(1)}x`]) {
      expect(recommendationsQuery.safeParse({ seed }).success).toBe(false);
    }
  });

  it("accepts a slider setting and refuses anything else", () => {
    expect(recommendationsQuery.parse({ seed: id(1), popularity: "obscure" }).popularity).toBe("obscure");
    expect(recommendationsQuery.parse({ seed: id(1), popularity: "mainstream" }).popularity).toBe("mainstream");
    expect(recommendationsQuery.safeParse({ seed: id(1), popularity: "louder" }).success).toBe(false);
  });

  it("accepts MBIDs to exclude, one or many", () => {
    expect(recommendationsQuery.parse({ seed: id(1), exclude: id(2) }).exclude).toEqual([id(2)]);
    expect(recommendationsQuery.parse({ seed: id(1), exclude: [id(2), id(3)] }).exclude).toEqual([id(2), id(3)]);
    expect(recommendationsQuery.safeParse({ seed: id(1), exclude: "Pond" }).success).toBe(false);
  });

  it("accepts at most 60 artists to exclude", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => id(i + 10));
    expect(recommendationsQuery.safeParse({ seed: id(1), exclude: ids(60) }).success).toBe(true);
    expect(recommendationsQuery.safeParse({ seed: id(1), exclude: ids(61) }).success).toBe(false);
  });
});

describe("previewsQuery", () => {
  // One request for every record still waiting on a preview, in the order to look them up
  it("takes one or many artist MBIDs, in order", () => {
    expect(previewsQuery.parse({ artist: id(1) })).toEqual({ artists: [id(1)] });
    expect(previewsQuery.parse({ artist: [id(2), id(1)] })).toEqual({ artists: [id(2), id(1)] });
  });

  it("takes at most a page of records", () => {
    expect(previewsQuery.safeParse({ artist: Array.from({ length: 10 }, (_, i) => id(i)) }).success).toBe(true);
    expect(previewsQuery.safeParse({ artist: Array.from({ length: 11 }, (_, i) => id(i)) }).success).toBe(false);
  });

  it("rejects a missing artist or one that isn't an MBID", () => {
    for (const query of [{}, { artist: " " }, { artist: "Pond" }]) {
      expect(previewsQuery.safeParse(query).success).toBe(false);
    }
  });
});

describe("reasonsQuery", () => {
  it("takes the same query as the list, plus the record on screen", () => {
    expect(reasonsQuery.parse({ seed: id(1), exclude: id(2), popularity: "obscure", first: id(3) })).toEqual({
      seeds: [id(1)],
      exclude: [id(2)],
      popularity: "obscure",
      first: id(3),
    });
  });

  it("works without a record on screen", () => {
    expect(reasonsQuery.parse({ seed: id(1) }).first).toBeUndefined();
  });
});
