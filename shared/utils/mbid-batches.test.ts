import { describe, expect, it } from "vitest";
import { mbidBatches } from "./mbid-batches";

const A = "42dd1862-7255-47ed-8584-651abce3bf53";
const B = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3";
const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;

describe("mbidBatches", () => {
  it("drops values that aren't MBIDs", () => {
    expect(mbidBatches(["not-a-uuid", A, "../../1/user/x", `${A}x`, A.toUpperCase()], 10)).toEqual([[A]]);
  });

  it("keeps each MBID once, in first-seen order", () => {
    expect(mbidBatches([B, A, B, A], 10)).toEqual([[B, A]]);
  });

  it("splits into batches of at most the given size", () => {
    const batches = mbidBatches(Array.from({ length: 250 }, (_, i) => uuid(i)), 100);
    expect(batches.map((b) => b.length)).toEqual([100, 100, 50]);
    expect(batches.flat()).toEqual(Array.from({ length: 250 }, (_, i) => uuid(i)));
  });

  it("gives no batches when nothing is valid", () => {
    expect(mbidBatches([], 10)).toEqual([]);
    expect(mbidBatches(["x"], 10)).toEqual([]);
  });
});
