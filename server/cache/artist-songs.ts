import { eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { mbArtistSongs } from "../db/schema";
import type { ItunesClient } from "../itunes/client";
import { MusicbrainzError, type MusicbrainzClient } from "../musicbrainz/client";
import { isFresh } from "../utils/is-fresh";
import { mapLimit } from "../utils/map-limit";
import { getArtistsByMbid } from "./artists";
import { pickArtistSong, pickItunesArtist } from "../utils/pick-itunes-song";

// Cache-aside for each artist's song in v3, in two steps:
// 1. which iTunes artist: MusicBrainz's Apple Music link, else an iTunes artist search. One
//    request per artist (MusicBrainz can't batch links), stored at once so a later failure keeps it
// 2. their songs: one iTunes lookup per store for the whole list, then pickArtistSong

type Deps = {
  db: Db;
  musicbrainz: Pick<MusicbrainzClient, "getAppleMusicArtistId" | "getArtists">;
  itunes: Pick<ItunesClient, "searchArtists" | "lookupSongs">;
  now: Date;
};

export type ArtistSong = typeof mbArtistSongs.$inferSelect;
// tags: when the caller has them already; otherwise looked up only if they're needed
type Artist = { mbid: string; name: string; tags?: string[] };

// Catalogs differ by store; an artist missing from one is often in another
const ITUNES_STORES = ["TW", "US", "JP"];
// The US store names genres in English, which is what MusicBrainz tags are in
const ARTIST_SEARCH_STORE = "US";
// MusicBrainz allows about one request a second; a few at once ride on its 503 retry
const LINK_CONCURRENCY = 3;

// The fresh row with its song, or null, without calling any API
export async function getCachedArtistSong({ db, now }: Pick<Deps, "db" | "now">, mbid: string): Promise<ArtistSong | null> {
  const [cached] = await db.select().from(mbArtistSongs).where(eq(mbArtistSongs.artistMbid, mbid));
  return cached && hasFreshSong(cached, now) ? cached : null;
}

// artists: rows in mb_artists (the foreign key needs them). The answer leaves out artists whose lookup failed: nothing about the failed step
// is stored, so the next request tries it again
export async function getArtistSongs(deps: Deps, artists: Artist[]): Promise<Map<string, ArtistSong>> {
  const found = new Map<string, ArtistSong>();
  if (artists.length === 0) return found;
  const rows = await deps.db
    .select()
    .from(mbArtistSongs)
    .where(inArray(mbArtistSongs.artistMbid, artists.map((a) => a.mbid)));
  const cached = new Map(rows.map((r) => [r.artistMbid, r]));

  // Step 1, for artists without a fresh iTunes artist
  const resolved = new Map<string, number | null>();
  for (const artist of artists) {
    const row = cached.get(artist.mbid);
    if (row && hasFreshSong(row, deps.now)) found.set(artist.mbid, row);
    else if (row && isFresh(row.fetchedAt, deps.now)) resolved.set(artist.mbid, row.itunesArtistId);
  }
  const unresolved = artists.filter((a) => !found.has(a.mbid) && !resolved.has(a.mbid));
  const looked = await mapLimit(unresolved, LINK_CONCURRENCY, (artist) =>
    findItunesArtist(deps, artist).then(
      (id) => ({ artist, id }),
      () => null,
    ),
  );
  const newlyResolved = looked.filter((l) => l !== null);
  if (newlyResolved.length > 0) {
    // A new iTunes artist means a new song to look up, so the song fields start over
    const values = newlyResolved.map(({ artist, id }) => ({ ...emptySong, artistMbid: artist.mbid, itunesArtistId: id, fetchedAt: deps.now }));
    await deps.db
      .insert(mbArtistSongs)
      .values(values)
      .onConflictDoUpdate({
        target: mbArtistSongs.artistMbid,
        set: { ...emptySong, itunesArtistId: sql`excluded.itunes_artist_id`, fetchedAt: sql`excluded.fetched_at` },
      });
    for (const { artist, id } of newlyResolved) resolved.set(artist.mbid, id);
  }

  // Step 2: each store once for everyone still without a song
  const songs = new Map<string, Pick<ArtistSong, "title" | "itunesId" | "previewUrl" | "artworkUrl">>();
  let waiting = [...resolved].filter((entry): entry is [string, number] => entry[1] !== null);
  let failed = false;
  for (const country of ITUNES_STORES) {
    if (waiting.length === 0) break;
    try {
      const list = await deps.itunes.lookupSongs(
        waiting.map(([, id]) => id),
        { country },
      );
      waiting = waiting.filter(([mbid, id]) => {
        const song = pickArtistSong(list, id);
        if (song) songs.set(mbid, { title: song.name, itunesId: song.id, previewUrl: song.previewUrl, artworkUrl: song.artworkUrl });
        return !song;
      });
    } catch {
      failed = true;
      break;
    }
  }
  // After a failure, the artists still waiting may be in a store not yet asked
  const unknown = new Set(failed ? waiting.map(([mbid]) => mbid) : []);
  const settled = [...resolved.keys()].filter((mbid) => !unknown.has(mbid));
  if (settled.length > 0) {
    const values = settled.map((mbid) => ({
      ...emptySong,
      ...songs.get(mbid),
      artistMbid: mbid,
      itunesArtistId: resolved.get(mbid)!,
      // Step 1's row exists; this only fills in the song
      fetchedAt: deps.now,
      songFetchedAt: deps.now,
    }));
    const written = await deps.db
      .insert(mbArtistSongs)
      .values(values)
      .onConflictDoUpdate({
        target: mbArtistSongs.artistMbid,
        set: {
          title: sql`excluded.title`,
          itunesId: sql`excluded.itunes_id`,
          previewUrl: sql`excluded.preview_url`,
          artworkUrl: sql`excluded.artwork_url`,
          songFetchedAt: sql`excluded.song_fetched_at`,
        },
      })
      .returning();
    for (const row of written) found.set(row.artistMbid, row);
  }
  return found;
}

const emptySong = { title: null, itunesId: null, previewUrl: null, artworkUrl: null, songFetchedAt: null };

function hasFreshSong(row: ArtistSong, now: Date): boolean {
  return isFresh(row.fetchedAt, now) && isFresh(row.songFetchedAt, now);
}

async function findItunesArtist(deps: Deps, artist: Artist): Promise<number | null> {
  const linked = await deps.musicbrainz.getAppleMusicArtistId(artist.mbid).catch((err: unknown) => {
    // Skipped for budget (the visitor's share or the site's): the name search still finds a song.
    // Its pick is kept for 30 days like a linked one; it's right for most names, and a miss is a
    // different song, not an error
    if (err instanceof MusicbrainzError && err.status === 429) return null;
    throw err;
  });
  if (linked !== null) return linked;
  // Without a link, tags help choose among same-name iTunes artists. Asked for here, not for the
  // whole page up front: most artists have a link (10 of 12 sampled), and every MusicBrainz
  // request counts against its one-a-second limit. The search goes on without them
  const tags = artist.tags ?? (await getArtistsByMbid(deps, [artist.mbid]).catch(() => new Map())).get(artist.mbid)?.tags ?? [];
  return pickItunesArtist(await deps.itunes.searchArtists(artist.name, { country: ARTIST_SEARCH_STORE }), { ...artist, tags });
}
