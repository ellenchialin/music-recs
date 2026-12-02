import { z } from "zod";
import { getArtistsByMbid, getListeners, getSimilarArtists } from "../cache/artists";
import { getGenreChart } from "../cache/genre-charts";
import type { Db } from "../db/client";
import type { ListenbrainzClient } from "../listenbrainz/client";
import type { MusicbrainzClient } from "../musicbrainz/client";
import type { SeenArtist } from "../utils/taste-agent";
import { searchArtistSuggestions } from "./artist-search";

// Runs one of the taste agent's lookups. Everything goes through the same caches and MusicBrainz
// and ListenBrainz budgets as the rest of the site. Each answer has three parts: what the model
// reads, a short summary for the page, and the artists (by MBID) the model may now suggest

type Deps = {
  db: Db;
  musicbrainz: Pick<MusicbrainzClient, "searchArtists" | "getArtists" | "searchByTag">;
  listenbrainz: Pick<ListenbrainzClient, "getSimilar" | "getPopularity">;
  now: Date;
};

export type ToolOutcome = { result: unknown; summary: string; artists: SeenArtist[] };

// Enough to choose from without filling the model's context
const LIST_LIMIT = 20;
const TAGS_SHOWN = 6;

// The name is only for the step's label on the page; the MBID is what's looked up
const artistInput = z.object({ mbid: z.string().trim().min(1).max(100), name: z.string().optional() });
const uuid = z.string().uuid();
const compact = new Intl.NumberFormat("en", { notation: "compact" });
const found = (n: number) => (n ? `${n} found` : "None found");
// Only when there is one: most artists have none, and every token counts in the model's context
const named = (a: { name: string; mbid: string; disambiguation?: string | null }) => ({
  name: a.name,
  mbid: a.mbid,
  ...(a.disambiguation ? { disambiguation: a.disambiguation } : {}),
});
const seen = (a: { name: string; mbid: string }): SeenArtist => ({ mbid: a.mbid, name: a.name });

export async function runTasteTool(deps: Deps, tool: string, input: unknown): Promise<ToolOutcome> {
  switch (tool) {
    case "search_artists": {
      const { query } = z.object({ query: z.string().trim().min(1).max(200) }).parse(input);
      const results = await searchArtistSuggestions(deps, query);
      return {
        result: { artists: results.map((r) => ({ ...named(r), listeners: r.listeners })) },
        summary: found(results.length),
        artists: results.map(seen),
      };
    }
    case "get_artist": {
      const { mbid } = artistInput.parse(input);
      const artist = await findArtist(deps, mbid);
      if (!artist) return notFound(mbid);
      const tags = artist.tags.slice(0, TAGS_SHOWN);
      const count = (await getListeners(deps, [artist.mbid])).get(artist.mbid) ?? null;
      const listeners = count === null ? "" : ` · ${compact.format(count)} listeners`;
      return {
        result: { ...named(artist), listeners: count, tags },
        summary: `${tags.slice(0, 3).join(", ") || "No tags"}${listeners}`,
        artists: [seen(artist)],
      };
    }
    case "get_similar_artists": {
      const { mbid } = artistInput.parse(input);
      const artist = await findArtist(deps, mbid);
      if (!artist) return notFound(mbid);
      const similar = ((await getSimilarArtists(deps, [artist])).get(artist.mbid) ?? []).slice(0, LIST_LIMIT);
      return {
        result: { artist: { name: artist.name, mbid: artist.mbid }, similar: similar.map(named) },
        summary: found(similar.length),
        artists: [artist, ...similar].map(seen),
      };
    }
    case "get_top_artists_for_tag": {
      const { tag } = z.object({ tag: z.string().trim().min(1).max(100) }).parse(input);
      const artists = (await getGenreChart(deps, tag)).slice(0, LIST_LIMIT);
      return { result: { tag, artists: artists.map(named) }, summary: found(artists.length), artists: artists.map(seen) };
    }
    default:
      throw new Error(`Unknown tool: ${tool}`);
  }
}

// null when it isn't an MBID or MusicBrainz doesn't know it; other errors (MusicBrainz down) fail the step
async function findArtist(deps: Deps, mbid: string) {
  if (!uuid.safeParse(mbid).success) return null;
  return (await getArtistsByMbid(deps, [mbid])).get(mbid.toLowerCase()) ?? null;
}

const notFound = (mbid: string): ToolOutcome => ({
  result: { error: `No artist with mbid ${mbid}. Use an mbid a lookup returned.` },
  summary: "Not found",
  artists: [],
});
