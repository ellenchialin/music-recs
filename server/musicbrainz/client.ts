import { USER_AGENT } from "../../shared/user-agent";
import { mbidBatches, validMbids } from "../../shared/utils/mbid-batches";
import { artistLinksResponse, artistSearchResponse, errorResponse, type MusicbrainzArtist } from "./schemas";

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

// music.apple.com/gb/artist/825833522, itunes.apple.com/gb/artist/id825833522, or with a name
// before the ID (music.apple.com/us/artist/jungle/825833522)
const APPLE_ARTIST = /^https?:\/\/(?:music|itunes)\.apple\.com\/(?:[a-z]{2}\/)?artist\/(?:[^/]+\/)?(?:id)?(\d+)/;

function appleMusicArtistId(links: string[]): number | null {
  for (const link of links) {
    const id = APPLE_ARTIST.exec(link)?.[1];
    if (id) return Number(id);
  }
  return null;
}

const isRealArtist = (a: MusicbrainzArtist) => !SPECIAL_PURPOSE.has(a.mbid) && !/^\[.*\]$/.test(a.name);

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

// Node's fetch says only "fetch failed"; the reason (ECONNRESET, a timeout) is in its cause
const causeOf = (err: unknown) => {
  const cause = (err as { cause?: { message?: string } })?.cause?.message;
  return cause ?? (err instanceof Error ? err.message : String(err));
};

export function createMusicbrainzClient({ fetch = globalThis.fetch }: { fetch?: Fetch } = {}) {
  async function get(label: string, url: URL): Promise<unknown> {
    // A dropped connection rejects with a bare TypeError; as our own error the route answers 502
    // and logs it, instead of an unhandled 500
    const res = await fetch(url, { headers: { "user-agent": USER_AGENT } }).catch((err: unknown) => {
      // The budget's own "over budget" error passes through as it is
      if (err instanceof MusicbrainzError) throw err;
      throw new MusicbrainzError(`${label}: connection failed (${causeOf(err)})`, 0);
    });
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
    return body;
  }

  async function search(label: string, query: string, limit: number): Promise<MusicbrainzArtist[]> {
    const url = new URL(SEARCH_URL);
    url.search = new URLSearchParams({ query, limit: String(limit), fmt: "json" }).toString();
    return artistSearchResponse.parse(await get(label, url)).filter(isRealArtist);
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

    // The iTunes artist ID from the artist's Apple Music link, which names the right iTunes artist
    // where a search by name can't ("Jungle" is ten artists there). null when there's no link
    async getAppleMusicArtistId(mbid: string): Promise<number | null> {
      if (validMbids([mbid]).length === 0) return null;
      const url = new URL(`${SEARCH_URL}/${mbid}`);
      url.search = new URLSearchParams({ inc: "url-rels", fmt: "json" }).toString();
      try {
        return appleMusicArtistId(artistLinksResponse.parse(await get("artist links", url)));
      } catch (err) {
        // Merged or deleted since we stored it
        if (err instanceof MusicbrainzError && err.status === 404) return null;
        throw err;
      }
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
