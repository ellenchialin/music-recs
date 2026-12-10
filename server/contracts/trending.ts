import { z } from "zod";

// What GET /api/trending answers; see collection.ts for the three uses

const trendingSong = z.strictObject({
  itunesId: z.number().int(),
  artistMbid: z.uuid(),
  artist: z.string(),
  title: z.string(),
  previewUrl: z.url().nullable().describe("A 30-second preview, when iTunes has one"),
  artworkUrl: z.url().nullable(),
  saves: z.number().int().min(2).describe("Visitors who saved it in the window and still have it saved"),
  lastSavedAt: z.iso.datetime(),
});

export const trendingResponse = z
  .strictObject({
    since: z.iso.datetime().describe("Start of the window: seven days before the request"),
    songs: z.array(trendingSong).max(10).describe("Most saved first; a tie goes to the song saved most recently"),
  })
  .describe("The songs saved most this week, over all visitors");
