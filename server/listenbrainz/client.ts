import type { z } from "zod";
import { USER_AGENT } from "../../shared/user-agent";
import {
  artistPopularityResponse,
  errorResponse,
  similarArtistsResponse,
  type ArtistPopularity,
  type SimilarArtist,
} from "./schemas";

const API_URL = "https://api.listenbrainz.org/1/";
const LABS_URL = "https://labs.api.listenbrainz.org/";
// The dataset ListenBrainz's own similar-artists page uses: listening sessions over ~20 years,
// at most 100 artists per seed
const SIMILAR_ALGORITHM = "session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30";

export class ListenbrainzError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ListenbrainzError";
  }
}

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export function createListenbrainzClient({ fetch = globalThis.fetch }: { fetch?: Fetch } = {}) {
  async function call<T extends z.ZodType>(label: string, url: URL, init: RequestInit, schema: T): Promise<z.output<T>> {
    const res = await fetch(url, { ...init, headers: { ...init.headers, "user-agent": USER_AGENT } });
    const text = await res.text();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      // The labs host answers bad input with an HTML page
      throw new ListenbrainzError(`${label}: HTTP ${res.status}, response is not JSON`, res.status);
    }
    if (!res.ok) {
      const error = errorResponse.safeParse(body);
      throw new ListenbrainzError(`${label}: HTTP ${res.status}${error.success ? `, ${error.data.error}` : ""}`, res.status);
    }
    return schema.parse(body);
  }

  return {
    // Similar artists for each seed, best first, in one call. A seed with no data gets []
    async getSimilar(mbids: string[]): Promise<Map<string, SimilarArtist[]>> {
      const bySeed = new Map<string, SimilarArtist[]>(mbids.map((m) => [m, []]));
      if (mbids.length === 0) return bySeed;
      const url = new URL("similar-artists/json", LABS_URL);
      for (const mbid of mbids) url.searchParams.append("artist_mbids", mbid);
      url.searchParams.set("algorithm", SIMILAR_ALGORITHM);

      const artists = await call("similar-artists", url, {}, similarArtistsResponse);
      for (const { referenceMbid, ...artist } of artists) bySeed.get(referenceMbid)?.push(artist);
      for (const list of bySeed.values()) list.sort((a, b) => b.score - a.score);
      return bySeed;
    },

    // Listener and listen counts for many artists in one call
    async getPopularity(mbids: string[]): Promise<Map<string, ArtistPopularity>> {
      if (mbids.length === 0) return new Map();
      const counts = await call(
        "popularity/artist",
        new URL("popularity/artist", API_URL),
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ artist_mbids: mbids }) },
        artistPopularityResponse,
      );
      return new Map(counts.map(({ mbid, ...c }) => [mbid, c]));
    },
  };
}

export type ListenbrainzClient = ReturnType<typeof createListenbrainzClient>;
