import { z } from "zod";

// Validates ListenBrainz responses and reshapes them: only the fields we use, "" to null

const mbid = z.string().uuid();

const similarArtist = z
  .object({
    artist_mbid: mbid,
    name: z.string().min(1),
    // MusicBrainz's disambiguation, e.g. "UK tubist / trombonist"; "" when there is none
    comment: z.string().nullish(),
    score: z.number().nonnegative(),
    reference_mbid: mbid,
  })
  .transform((a) => ({
    referenceMbid: a.reference_mbid,
    mbid: a.artist_mbid,
    name: a.name,
    disambiguation: a.comment ? a.comment : null,
    score: a.score,
  }));

export const similarArtistsResponse = z.array(similarArtist);

// Counts are null for artists nobody has listened to yet
const count = z
  .number()
  .int()
  .nonnegative()
  .nullish()
  .transform((n) => n ?? 0);

export const artistPopularityResponse = z.array(
  z
    .object({ artist_mbid: mbid, total_listen_count: count, total_user_count: count })
    .transform((a) => ({ mbid: a.artist_mbid, listeners: a.total_user_count, listens: a.total_listen_count })),
);

// e.g. { "code": 429, "error": "Too many requests" }
export const errorResponse = z.object({ code: z.number().int(), error: z.string() });

export type SimilarArtist = Omit<z.output<typeof similarArtist>, "referenceMbid">;
export type ArtistPopularity = { listeners: number; listens: number };
