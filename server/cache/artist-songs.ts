import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { mbArtistSongs } from "../db/schema";
import type { ItunesClient } from "../itunes/client";
import type { ItunesSong } from "../itunes/schemas";
import type { MusicbrainzClient } from "../musicbrainz/client";
import { isFresh } from "../utils/is-fresh";
import { pickArtistSong, pickItunesArtist } from "../utils/pick-itunes-song";

// Cache-aside for each artist's song in v3: which iTunes artist (MusicBrainz's Apple Music link,
// else an iTunes artist search) → that artist's songs → pickArtistSong

type Deps = {
  db: Db;
  musicbrainz: Pick<MusicbrainzClient, "getAppleMusicArtistId">;
  itunes: Pick<ItunesClient, "searchArtists" | "lookupSongs">;
  now: Date;
};

export type ArtistSong = typeof mbArtistSongs.$inferSelect;

// Catalogs differ by store; an artist missing from one is often in another
const ITUNES_STORES = ["TW", "US", "JP"];
// The US store names genres in English, which is what MusicBrainz tags are in
const ARTIST_SEARCH_STORE = "US";

// The fresh cached row, or null without calling any API
export async function getCachedArtistSong({ db, now }: Pick<Deps, "db" | "now">, mbid: string): Promise<ArtistSong | null> {
  const [cached] = await db.select().from(mbArtistSongs).where(eq(mbArtistSongs.artistMbid, mbid));
  return cached && isFresh(cached.fetchedAt, now) ? cached : null;
}

// artist: a row in mb_artists (the foreign key needs it); tags help choose among same-name artists.
// Any API error throws and stores nothing, so the next request tries again
export async function getArtistSong(deps: Deps, artist: { mbid: string; name: string; tags: string[] }): Promise<ArtistSong | null> {
  const cached = await getCachedArtistSong(deps, artist.mbid);
  if (cached) return cached;

  const itunesArtistId =
    (await deps.musicbrainz.getAppleMusicArtistId(artist.mbid)) ??
    pickItunesArtist(await deps.itunes.searchArtists(artist.name, { country: ARTIST_SEARCH_STORE }), artist);

  let song: ItunesSong | null = null;
  if (itunesArtistId !== null) {
    for (const country of ITUNES_STORES) {
      song = pickArtistSong(await deps.itunes.lookupSongs(itunesArtistId, { country }), itunesArtistId);
      if (song) break;
    }
  }

  const values = {
    itunesArtistId,
    title: song?.name ?? null,
    itunesId: song?.id ?? null,
    previewUrl: song?.previewUrl ?? null,
    artworkUrl: song?.artworkUrl ?? null,
    fetchedAt: deps.now,
  };
  const [row] = await deps.db
    .insert(mbArtistSongs)
    .values({ artistMbid: artist.mbid, ...values })
    .onConflictDoUpdate({ target: mbArtistSongs.artistMbid, set: values })
    .returning();
  return row!;
}
