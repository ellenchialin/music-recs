import { describe, expect, it } from "vitest";
import { scaleScores } from "./scale-scores";

describe("scaleScores", () => {
  it("divides every score by the list's highest, so the best match is 1", () => {
    expect(scaleScores([376, 188, 94])).toEqual([1, 0.5, 0.25]);
  });

  it("scales each list on its own, whatever its size", () => {
    expect(scaleScores([1242, 621])).toEqual(scaleScores([376, 188]));
  });

  it("keeps the input order, even when the highest isn't first", () => {
    expect(scaleScores([50, 200, 100])).toEqual([0.25, 1, 0.5]);
  });

  it("gives a single score 1", () => {
    expect(scaleScores([26])).toEqual([1]);
  });

  it("returns an empty list for no scores", () => {
    expect(scaleScores([])).toEqual([]);
  });

  // Dividing by 0 gives NaN, which the database's 0–1 check would reject
  it("gives 0 to every score when the highest is 0", () => {
    expect(scaleScores([0, 0])).toEqual([0, 0]);
  });
});
