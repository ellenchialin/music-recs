import { z } from "zod";
import { MAX_DESCRIPTION_LENGTH } from "../../shared/types/describe";

// POST /api/describe { description } → Server-Sent Events, one schema per event name for the
// JSON in its data. Mirrors DescribeEvent in shared/types/describe.ts

export const describeRequest = z.object({
  description: z.string().trim().min(1).max(MAX_DESCRIPTION_LENGTH).describe("What the visitor wants to hear, in their words"),
});

const step = z.discriminatedUnion("status", [
  z.strictObject({ id: z.string(), label: z.string(), status: z.literal("running") }),
  z.strictObject({ id: z.string(), label: z.string(), status: z.literal("done"), summary: z.string() }),
  z.strictObject({ id: z.string(), label: z.string(), status: z.literal("failed") }),
]);

export const describeEvents = {
  step: step.describe("A lookup the agent started or finished"),
  suggestion: z
    .strictObject({ artists: z.array(z.strictObject({ name: z.string(), mbid: z.uuid(), why: z.string() })) })
    .describe("The artists to start recommendations from"),
  done: z.strictObject({}),
  stopped: z
    .strictObject({ why: z.enum(["off", "limit", "failed", "timeout", "nothing"]) })
    .describe("The agent stopped without a suggestion: off (no model), limit (today's budget is spent), failed, timeout, or nothing that fits"),
};
