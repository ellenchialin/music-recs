import { z } from "zod";

// Validates MusicBrainz search responses and reshapes them: only the fields we use, "" to null

const tag = z.object({ name: z.string().min(1), count: z.number().int() });

const artist = z
  .object({
    id: z.string().uuid(),
    name: z.string().min(1),
    disambiguation: z.string().nullish(),
    score: z.number(),
    tags: z.array(tag).optional(),
  })
  .transform((a) => ({
    mbid: a.id,
    name: a.name,
    disambiguation: a.disambiguation ? a.disambiguation : null,
    score: a.score,
    // Most votes first; a tag voted down to zero or below isn't one
    tags: (a.tags ?? [])
      .filter((t) => t.count > 0)
      .sort((x, y) => y.count - x.count)
      .map((t) => t.name),
  }));

export const artistSearchResponse = z.object({ artists: z.array(artist) }).transform((r) => r.artists);

export type MusicbrainzArtist = z.output<typeof artist>;

export const errorResponse = z.object({ error: z.string() });

// One artist's links (inc=url-rels): just the URLs
export const artistLinksResponse = z
  .object({ relations: z.array(z.object({ url: z.object({ resource: z.string() }).optional() })).optional() })
  .transform((a) => (a.relations ?? []).flatMap((r) => (r.url ? [r.url.resource] : [])));
