import { z } from "zod";
import { mbid } from "../services/recommendations-query";

// What the /api/collection routes take and answer. The routes validate requests with these, the
// OpenAPI document (public/openapi.json) is built from them, and the API tests check real answers
// against them: one description, three uses

export const collectionSongParams = z.object({
  artistMbid: mbid.describe("The artist's MusicBrainz ID, as the recommendation card has it"),
});

const savedSong = z.strictObject({
  itunesId: z.number().int(),
  artistMbid: z.uuid(),
  artist: z.string(),
  title: z.string(),
  previewUrl: z.url().nullable().describe("A 30-second preview, when iTunes has one"),
  artworkUrl: z.url().nullable(),
  addedAt: z.iso.datetime(),
});

export const collectionResponse = z
  .strictObject({
    name: z.string(),
    songs: z.array(savedSong).describe("In the order they were saved"),
    limit: z.number().int().describe("How many songs the collection can hold"),
  })
  .describe("The visitor's one collection: at most one song per artist");
