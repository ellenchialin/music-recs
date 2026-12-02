import type { z } from "zod";
import { artistSearchResponse, errorResponse, lookupResponse, searchResponse, type ItunesArtist, type ItunesSong, type ItunesTrack } from "./schemas";

const BASE_URL = "https://itunes.apple.com/";

export class ItunesError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ItunesError";
  }
}

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

// No API key needed. The store (country) changes the catalog, name spellings and previews
export function createItunesClient({ fetch = globalThis.fetch, country = "TW" }: { fetch?: Fetch; country?: string } = {}) {
  async function call<T extends z.ZodType>(label: string, path: string, params: Record<string, string>, schema: T): Promise<z.output<T>> {
    const url = new URL(path, BASE_URL);
    url.search = new URLSearchParams(params).toString();

    const res = await fetch(url);
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new ItunesError(`${label}: HTTP ${res.status}, response is not JSON`, res.status);
    }

    // Unlike Last.fm, iTunes errors use HTTP status codes
    if (!res.ok) {
      const error = errorResponse.safeParse(body);
      throw new ItunesError(`${label}: ${error.success ? error.data.errorMessage : `HTTP ${res.status}`}`, res.status);
    }
    return schema.parse(body);
  }

  type Options = { limit?: number; country?: string };

  return {
    async searchTracks(term: string, { limit = 10, country: store = country }: Options = {}): Promise<ItunesTrack[]> {
      return call("search", "search", { term, entity: "song", limit: String(limit), country: store }, searchResponse);
    },

    // Artists by name. A song search can't find an artist whose name is a common word: "Jungle"
    // returns songs titled Jungle by others
    async searchArtists(term: string, { limit = 10, country: store = country }: Options = {}): Promise<ItunesArtist[]> {
      return call("artist search", "search", { term, entity: "musicArtist", limit: String(limit), country: store }, artistSearchResponse);
    },

    // Artists' songs by iTunes artist ID, most popular first, in one request for the whole list
    // (the limit applies to each artist). The caller tells them apart by artistId
    async lookupSongs(artistIds: number[], { limit = 10, country: store = country }: Options = {}): Promise<ItunesSong[]> {
      if (artistIds.length === 0) return [];
      return call("song lookup", "lookup", { id: artistIds.join(","), entity: "song", limit: String(limit), country: store }, lookupResponse);
    },
  };
}

export type ItunesClient = ReturnType<typeof createItunesClient>;
