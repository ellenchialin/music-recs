import { describe, expect, it } from "vitest";
import { MAX_DESCRIPTION_LENGTH } from "../../shared/types/describe";
import { TASTE_TOOLS, checkSuggestion, describeRequest, describeStep, seenArtists } from "./taste-agent";

describe("TASTE_TOOLS", () => {
  it("offers four read-only lookups and one way to finish", () => {
    expect(TASTE_TOOLS.map((t) => t.name)).toEqual([
      "search_artists",
      "get_artist",
      "get_similar_artists",
      "get_top_artists_for_tag",
      "suggest_artists",
    ]);
  });
});

describe("describeStep", () => {
  // Shown on the page as each step runs, so they read as plain sentences
  it("labels each lookup with what it's about", () => {
    expect(describeStep("search_artists", { query: "lazy jazz" })).toBe('Searching for "lazy jazz"');
    expect(describeStep("get_artist", { mbid: id(1), name: "Tame Impala" })).toBe("Looking up Tame Impala");
    expect(describeStep("get_similar_artists", { mbid: id(1), name: "Tame Impala" })).toBe("Finding artists like Tame Impala");
    expect(describeStep("get_top_artists_for_tag", { tag: "jazz" })).toBe('Finding top "jazz" artists');
    expect(describeStep("suggest_artists", {})).toBe("Choosing artists");
  });

  it("still reads as a sentence when the model leaves out the name", () => {
    expect(describeStep("get_artist", { mbid: id(1) })).toBe("Looking up an artist");
  });
});

// Readable fake MBIDs: id(1) = 00000000-0000-4000-8000-000000000001
function id(n: number) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

describe("seenArtists", () => {
  it("keeps every artist a lookup returned, by MBID", () => {
    const seen = seenArtists();
    seen.add([{ mbid: id(1), name: "Tame Impala" }, { mbid: id(2), name: "Pond" }]);
    seen.add([{ mbid: id(2), name: "Pond" }]);

    expect(seen.find(id(1))).toEqual({ mbid: id(1), name: "Tame Impala" });
    expect(seen.find(id(1).toUpperCase())).toEqual({ mbid: id(1), name: "Tame Impala" });
    expect(seen.find(id(3))).toBeNull();
  });

  // Two artists called Steve Lacy are two artists
  it("keeps same-name artists apart", () => {
    const seen = seenArtists();
    seen.add([{ mbid: id(1), name: "Steve Lacy" }, { mbid: id(2), name: "Steve Lacy" }]);

    expect(seen.find(id(2))).toEqual({ mbid: id(2), name: "Steve Lacy" });
  });
});

describe("checkSuggestion", () => {
  const seen = seenArtists();
  seen.add(["Pond", "Khruangbin", "Temples", "GUM"].map((name, i) => ({ mbid: id(i + 1), name })));

  it("accepts one to three looked-up artists, named as the lookups returned them", () => {
    expect(
      checkSuggestion({ artists: [{ mbid: id(1), why: " Same psych sound, faster. " }, { mbid: id(2).toUpperCase(), why: "Steady groove." }] }, seen),
    ).toEqual({
      ok: true,
      artists: [
        { name: "Pond", mbid: id(1), why: "Same psych sound, faster." },
        { name: "Khruangbin", mbid: id(2), why: "Steady groove." },
      ],
    });
  });

  // The model is told so it can try again with artists it actually looked up
  it("refuses MBIDs no lookup returned, and says which", () => {
    expect(checkSuggestion({ artists: [{ mbid: id(1), why: "Psych." }, { mbid: id(9), why: "Great." }] }, seen)).toEqual({
      ok: false,
      error: `Only suggest artists your lookups returned, by the mbid they returned. Not found: ${id(9)}`,
    });
  });

  it("refuses an empty list, more than three, and repeats", () => {
    expect(checkSuggestion({ artists: [] }, seen).ok).toBe(false);
    expect(checkSuggestion({ artists: [1, 2, 3, 4].map((n) => ({ mbid: id(n), why: "x" })) }, seen).ok).toBe(false);
    expect(checkSuggestion({ artists: [{ mbid: id(1), why: "x" }, { mbid: id(1).toUpperCase(), why: "y" }] }, seen).ok).toBe(false);
  });

  it("refuses a missing or too long why", () => {
    expect(checkSuggestion({ artists: [{ mbid: id(1), why: "" }] }, seen).ok).toBe(false);
    expect(checkSuggestion({ artists: [{ mbid: id(1), why: "x".repeat(81) }] }, seen).ok).toBe(false);
  });

  it("refuses input that isn't the expected shape", () => {
    expect(checkSuggestion({ artists: "Pond" }, seen).ok).toBe(false);
    expect(checkSuggestion({ artists: [{ name: "Pond", why: "x" }] }, seen).ok).toBe(false);
    expect(checkSuggestion(null, seen).ok).toBe(false);
  });
});

describe("MAX_DESCRIPTION_LENGTH", () => {
  it("leaves room for a sentence or two, not an essay", () => {
    expect(MAX_DESCRIPTION_LENGTH).toBe(200);
  });
});

describe("describeRequest", () => {
  it("takes a trimmed description", () => {
    expect(describeRequest.parse({ description: "  Lazy jazz for a rainy afternoon " })).toEqual({ description: "Lazy jazz for a rainy afternoon" });
  });

  it("refuses an empty or too long description", () => {
    expect(describeRequest.safeParse({ description: "   " }).success).toBe(false);
    expect(describeRequest.safeParse({ description: "x".repeat(MAX_DESCRIPTION_LENGTH + 1) }).success).toBe(false);
    expect(describeRequest.safeParse({}).success).toBe(false);
  });
});

