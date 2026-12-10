import { z } from "zod";

// The JSON body of every error answer (h3's createError). Not strict: h3 adds fields of its own
// (url, data) that clients shouldn't rely on
export const errorResponse = z
  .object({
    statusCode: z.number().int(),
    statusMessage: z.string().describe("Safe to show to the visitor"),
  })
  .describe("An error answer");
