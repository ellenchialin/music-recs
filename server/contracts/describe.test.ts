import { describe, expect, it } from "vitest";
import { MAX_DESCRIPTION_LENGTH } from "../../shared/types/describe";
import { describeRequest } from "./describe";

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
