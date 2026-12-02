import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { normalizeArtistName } from "../../shared/utils/normalize-artist-name";
import type { Suggestion } from "../../shared/utils/suggestion-match";

// Instant autocomplete from artists already in our database: seeds people looked up and everyone
// their similar-artist lists brought in. Matches the start of the name or of any word, which
// MusicBrainz's search can't ("radioh" finds nothing there). Artists in more similar lists come
// first, a rough stand-in for popularity. A few milliseconds, so the page shows these while it
// waits for MusicBrainz, which allows one request a second for the whole site
const LIMIT = 5;

export async function searchKnownArtists(db: Db, typed: string): Promise<Suggestion[]> {
  const t = normalizeArtistName(typed);
  if (t.length < 2) return [];
  // LIKE's wildcards, so "100%" is plain text; backslash is Postgres's default escape
  const like = t.replace(/[\\%_]/g, (c) => `\\${c}`);
  const rows = await db.execute<{ mbid: string; name: string; disambiguation: string | null; listeners: number | null }>(sql`
    select a.mbid, a.name, a.disambiguation, a.listeners
    from mb_artists a
    where a.name_norm like ${`${like}%`} or a.name_norm like ${`% ${like}%`}
    order by (select count(*) from mb_artist_similar s where s.similar_mbid = a.mbid) desc,
      a.listeners desc nulls last, a.name_norm, a.mbid
    limit ${LIMIT}
  `);
  return rows.map((r) => ({ name: r.name, mbid: r.mbid, disambiguation: r.disambiguation, listeners: r.listeners }));
}
