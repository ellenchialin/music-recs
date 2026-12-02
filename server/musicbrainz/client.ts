import { USER_AGENT } from "../../shared/user-agent";
import { mbidBatches } from "../../shared/utils/mbid-batches";
import { artistSearchResponse, errorResponse, type MusicbrainzArtist } from "./schemas";

const SEARCH_URL = "https://musicbrainz.org/ws/2/artist";
// Below this, matches are word overlaps ("no such artist" finds "No Doubt"), not the artist typed
const MIN_SCORE = 80;
// Placeholders MusicBrainz credits releases to; never a real artist to recommend. Others in brackets
// ("[unknown]", "[traditional]") are caught by name
const SPECIAL_PURPOSE = new Set([
  "89ad4ac3-39f7-470e-963a-56509c546377", // Various Artists
  "eec63d3c-3b81-4ad4-b1e4-7c147d4d2b61", // [no artist]
]);
const PAGE_SIZE = 100;

export class MusicbrainzError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "MusicbrainzError";
  }
}

// The search takes Lucene syntax. A visitor's words are searched as plain text: special characters
// are escaped and AND/OR/NOT lowercased, so "arid:…" or "*" can't widen or change the query
export function escapeLucene(text: string): string {
  return text.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, "\\$&").replace(/\b(AND|OR|NOT)\b/g, (op) => op.toLowerCase());
}

const isRealArtist = (a: MusicbrainzArtist) => !SPECIAL_PURPOSE.has(a.mbid) && !/^\[.*\]$/.test(a.name);

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export function createMusicbrainzClient({ fetch = globalThis.fetch }: { fetch?: Fetch } = {}) {
  async function search(label: string, query: string, limit: number): Promise<MusicbrainzArtist[]> {
    const url = new URL(SEARCH_URL);
    url.search = new URLSearchParams({ query, limit: String(limit), fmt: "json" }).toString();
    const res = await fetch(url, { headers: { "user-agent": USER_AGENT } });
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      // Over the rate limit MusicBrainz answers 503 with an HTML page
      throw new MusicbrainzError(`${label}: HTTP ${res.status}${res.ok ? ", response is not JSON" : ""}`, res.status);
    }
    if (!res.ok) {
      const error = errorResponse.safeParse(body);
      throw new MusicbrainzError(`${label}: HTTP ${res.status}${error.success ? `, ${error.data.error}` : ""}`, res.status);
    }
    return artistSearchResponse.parse(body).filter(isRealArtist);
  }

  return {
    // Free-text search over names and aliases ("sunset rollercoaster" finds 落日飛車). Ranked by text
    // match, not popularity
    async searchArtists(text: string, { limit = 10 } = {}) {
      if (!text.trim()) return [];
      const artists = await search("artist search", escapeLucene(text.trim()), limit);
      return artists.filter((a) => a.score >= MIN_SCORE).map(({ tags: _tags, ...a }) => a);
    },

    // Artists by MBID with their tags, one call per 100 (the most a search page returns)
    async getArtists(mbids: string[]): Promise<Map<string, MusicbrainzArtist>> {
      const byMbid = new Map<string, MusicbrainzArtist>();
      for (const batch of mbidBatches(mbids, PAGE_SIZE)) {
        const artists = await search("artist lookup", batch.map((m) => `arid:${m}`).join(" OR "), batch.length);
        for (const a of artists) byMbid.set(a.mbid, a);
      }
      return byMbid;
    },

    // Artists carrying a tag, ranked by how well the tag matches, not by popularity
    async searchByTag(tag: string, { limit = 50 } = {}) {
      // tag:"" would match nothing useful and still spend the site's one request a second
      if (!tag.trim()) return [];
      return search("tag search", `tag:"${escapeLucene(tag.trim())}"`, limit);
    },
  };
}

export type MusicbrainzClient = ReturnType<typeof createMusicbrainzClient>;
