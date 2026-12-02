import type { z } from "zod";
import { USER_AGENT } from "../../shared/user-agent";
import { mbidBatches } from "../../shared/utils/mbid-batches";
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
// Seeds go in the query string: 25 keeps the URL near 1.5 kB. The app sends at most 3; batches
// only matter if a caller passes more. Calls run one after another: both APIs allow 1 a second
const SIMILAR_BATCH = 25;
const POPULARITY_BATCH = 100;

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

// Node's fetch says only "fetch failed"; the reason (ECONNRESET, a timeout) is in its cause
const causeOf = (err: unknown) => {
  const cause = (err as { cause?: { message?: string } })?.cause?.message;
  return cause ?? (err instanceof Error ? err.message : String(err));
};

export function createListenbrainzClient({ fetch = globalThis.fetch }: { fetch?: Fetch } = {}) {
  async function call<T extends z.ZodType>(label: string, url: URL, init: RequestInit, schema: T): Promise<z.output<T>> {
    // A dropped connection rejects with a bare TypeError; as our own error the route answers 502
    // and logs it, instead of an unhandled 500
    const res = await fetch(url, { ...init, headers: { ...init.headers, "user-agent": USER_AGENT } }).catch((err: unknown) => {
      // The budget's own "over budget" error passes through as it is
      if (err instanceof ListenbrainzError) throw err;
      throw new ListenbrainzError(`${label}: connection failed (${causeOf(err)})`, 0);
    });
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
    // Similar artists for each seed, best first, in one call per 25 seeds. A seed with no data gets [];
    // a value that isn't an MBID gets no entry
    async getSimilar(mbids: string[]): Promise<Map<string, SimilarArtist[]>> {
      const bySeed = new Map<string, SimilarArtist[]>();
      for (const batch of mbidBatches(mbids, SIMILAR_BATCH)) {
        for (const mbid of batch) bySeed.set(mbid, []);
        const url = new URL("similar-artists/json", LABS_URL);
        for (const mbid of batch) url.searchParams.append("artist_mbids", mbid);
        url.searchParams.set("algorithm", SIMILAR_ALGORITHM);

        const artists = await call("similar-artists", url, {}, similarArtistsResponse);
        for (const { referenceMbid, ...artist } of artists) bySeed.get(referenceMbid)?.push(artist);
      }
      for (const list of bySeed.values()) list.sort((a, b) => b.score - a.score);
      return bySeed;
    },

    // Listener and listen counts for many artists, one call per 100
    async getPopularity(mbids: string[]): Promise<Map<string, ArtistPopularity>> {
      const byMbid = new Map<string, ArtistPopularity>();
      for (const batch of mbidBatches(mbids, POPULARITY_BATCH)) {
        const counts = await call(
          "popularity/artist",
          new URL("popularity/artist", API_URL),
          { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ artist_mbids: batch }) },
          artistPopularityResponse,
        );
        for (const { mbid, ...c } of counts) byMbid.set(mbid, c);
      }
      return byMbid;
    },
  };
}

export type ListenbrainzClient = ReturnType<typeof createListenbrainzClient>;
