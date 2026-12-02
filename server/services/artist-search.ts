import { getListeners } from "../cache/artists";
import type { Db } from "../db/client";
import { mbArtists } from "../db/schema";
import type { ListenbrainzClient } from "../listenbrainz/client";
import type { MusicbrainzClient } from "../musicbrainz/client";
import { normalizeArtistName } from "../../shared/utils/normalize-artist-name";
import type { Suggestion } from "../../shared/utils/suggestion-match";

// Type-ahead from MusicBrainz, for names our own table doesn't know yet. Every match is shown with
// its disambiguation line, so the visitor picks the right Jungle; the MBID travels with the seed.
// One MusicBrainz request per text: its budget is one a second for the whole site, so there's no
// second search for a half-typed last word (our own table covers prefixes)

type Deps = {
  db: Db;
  musicbrainz: Pick<MusicbrainzClient, "searchArtists">;
  listenbrainz: Pick<ListenbrainzClient, "getPopularity">;
  now: Date;
};

const SEARCH_LIMIT = 15;
const LIMIT = 8;

// Exact name matches first: Enter takes the top suggestion, and "Jungle" must mean a band called
// Jungle even though Jungle Brothers has more listeners. Then ListenBrainz listeners, then
// MusicBrainz's text-match order
export async function searchArtistSuggestions(deps: Deps, typed: string): Promise<Suggestion[]> {
  const found = await deps.musicbrainz.searchArtists(typed, { limit: SEARCH_LIMIT });
  if (found.length === 0) return [];

  // Stored as name-only rows, like similar artists: tags come later, when they're needed.
  // Existing rows keep what was looked up
  await deps.db
    .insert(mbArtists)
    .values(found.map((a) => ({ mbid: a.mbid, name: a.name, nameNorm: normalizeArtistName(a.name), disambiguation: a.disambiguation })))
    .onConflictDoNothing();
  const listeners = await getListeners(deps, found.map((a) => a.mbid));

  const wanted = normalizeArtistName(typed);
  return found
    .map((a, order) => ({ a, order, exact: normalizeArtistName(a.name) === wanted, count: listeners.get(a.mbid) ?? null }))
    .sort((x, y) => Number(y.exact) - Number(x.exact) || (y.count ?? -1) - (x.count ?? -1) || x.order - y.order)
    .slice(0, LIMIT)
    .map(({ a, count }) => ({ name: a.name, mbid: a.mbid, disambiguation: a.disambiguation, listeners: count }));
}
