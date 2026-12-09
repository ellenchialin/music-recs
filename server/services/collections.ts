import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { collectionItems, collections, mbArtistSongs, mbArtists, visitors } from "../db/schema";

// A visitor's one list of saved songs (a small practice feature: one list, 20 songs).
// The limits are database constraints (migration 0014); this service gives them friendly errors
// and keeps positions 0..n-1 with no gaps

// Must match the collection_items_position_range check (positions 0–19)
export const COLLECTION_LIMIT = 20;
const DEFAULT_NAME = "Saved";

type Deps = { db: Db; now: Date };
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type SavedSong = {
  itunesId: number;
  artistMbid: string;
  artist: string;
  title: string;
  previewUrl: string | null;
  artworkUrl: string | null;
  addedAt: Date;
};
export type Collection = { name: string; songs: SavedSong[]; limit: number };

export class SongUnavailableError extends Error {
  constructor() {
    super("This artist has no song to save yet");
    this.name = "SongUnavailableError";
  }
}
export class CollectionFullError extends Error {
  constructor() {
    super(`A collection holds at most ${COLLECTION_LIMIT} songs`);
    this.name = "CollectionFullError";
  }
}
export class InvalidOrderError extends Error {
  constructor() {
    super("The new order must list every saved song exactly once");
    this.name = "InvalidOrderError";
  }
}

const songColumns = {
  itunesId: collectionItems.itunesId,
  artistMbid: collectionItems.artistMbid,
  artist: collectionItems.artist,
  title: collectionItems.title,
  previewUrl: collectionItems.previewUrl,
  artworkUrl: collectionItems.artworkUrl,
  addedAt: collectionItems.addedAt,
};

// Read-only: a visitor who never saved gets an empty list, and no rows are created
export async function getCollection({ db }: Pick<Deps, "db">, { visitorId }: { visitorId: string }): Promise<Collection> {
  const [found] = await db.select({ id: collections.id, name: collections.name }).from(collections).where(eq(collections.visitorId, visitorId));
  if (!found) return empty();
  return { name: found.name, songs: await songsOf(db, found.id), limit: COLLECTION_LIMIT };
}

export async function saveSong(deps: Deps, { visitorId, artistMbid }: { visitorId: string; artistMbid: string }): Promise<Collection> {
  // Looked up outside the transaction: it only reads the cache, so it needn't hold the lock
  const song = await cachedSong(deps.db, artistMbid);

  return deps.db.transaction(async (tx) => {
    await tx.insert(visitors).values({ id: visitorId }).onConflictDoNothing();
    await tx.insert(collections).values({ visitorId, name: DEFAULT_NAME, createdAt: deps.now, updatedAt: deps.now }).onConflictDoNothing();
    const collection = await lockCollection(tx, visitorId);
    const songs = await songsOf(tx, collection!.id);

    if (songs.some((s) => s.itunesId === song.itunesId)) return { name: collection!.name, songs, limit: COLLECTION_LIMIT };
    if (songs.length >= COLLECTION_LIMIT) throw new CollectionFullError();

    const saved = { ...song, addedAt: deps.now };
    await tx.insert(collectionItems).values({ collectionId: collection!.id, position: songs.length, ...saved });
    await touch(tx, collection!.id, deps.now);
    return { name: collection!.name, songs: [...songs, saved], limit: COLLECTION_LIMIT };
  });
}

// Removing a song that isn't saved succeeds and changes nothing, like a repeated DELETE should
export async function removeSong(deps: Deps, { visitorId, itunesId }: { visitorId: string; itunesId: number }): Promise<Collection> {
  return deps.db.transaction(async (tx) => {
    const collection = await lockCollection(tx, visitorId);
    if (!collection) return empty();
    const songs = await songsOf(tx, collection.id);
    if (!songs.some((s) => s.itunesId === itunesId)) return { name: collection.name, songs, limit: COLLECTION_LIMIT };

    const kept = songs.filter((s) => s.itunesId !== itunesId);
    await rewrite(tx, collection.id, kept, deps.now);
    return { name: collection.name, songs: kept, limit: COLLECTION_LIMIT };
  });
}

export async function reorderSongs(deps: Deps, { visitorId, itunesIds }: { visitorId: string; itunesIds: number[] }): Promise<Collection> {
  return deps.db.transaction(async (tx) => {
    const collection = await lockCollection(tx, visitorId);
    const songs = collection ? await songsOf(tx, collection.id) : [];
    const byId = new Map(songs.map((s) => [s.itunesId, s]));
    // Same length and no repeats, all of them saved: then it's exactly the saved songs, reordered
    const isPermutation = itunesIds.length === songs.length && new Set(itunesIds).size === itunesIds.length && itunesIds.every((id) => byId.has(id));
    if (!isPermutation) throw new InvalidOrderError();
    if (!collection) return empty();

    const ordered = itunesIds.map((id) => byId.get(id)!);
    await rewrite(tx, collection.id, ordered, deps.now);
    return { name: collection.name, songs: ordered, limit: COLLECTION_LIMIT };
  });
}

async function cachedSong(db: Db, artistMbid: string) {
  const [song] = await db
    .select({
      itunesId: mbArtistSongs.itunesId,
      artistMbid: mbArtistSongs.artistMbid,
      artist: mbArtists.name,
      title: mbArtistSongs.title,
      previewUrl: mbArtistSongs.previewUrl,
      artworkUrl: mbArtistSongs.artworkUrl,
    })
    .from(mbArtistSongs)
    .innerJoin(mbArtists, eq(mbArtists.mbid, mbArtistSongs.artistMbid))
    .where(and(eq(mbArtistSongs.artistMbid, artistMbid), isNotNull(mbArtistSongs.itunesId), isNotNull(mbArtistSongs.title)));
  if (!song) throw new SongUnavailableError();
  return { ...song, itunesId: song.itunesId!, title: song.title! };
}

// Locks the visitor's collection row until the transaction ends, so two requests for the same
// collection run one after the other: each sees the other's songs before picking a position.
// The constraints would stop a 21st song anyway; the lock stops two saves from colliding on the
// same position and failing although there was room
async function lockCollection(tx: Tx, visitorId: string) {
  const [row] = await tx.select({ id: collections.id, name: collections.name }).from(collections).where(eq(collections.visitorId, visitorId)).for("update");
  return row;
}

function songsOf(db: Db | Tx, collectionId: string): Promise<SavedSong[]> {
  return db.select(songColumns).from(collectionItems).where(eq(collectionItems.collectionId, collectionId)).orderBy(asc(collectionItems.position));
}

// Delete and insert again in the new order: updating positions in place would collide with the
// unique position while two songs swap, and Postgres checks that constraint row by row.
// At most 20 rows, and added_at is copied over so trending still knows when each was saved
async function rewrite(tx: Tx, collectionId: string, songs: SavedSong[], now: Date) {
  await tx.delete(collectionItems).where(eq(collectionItems.collectionId, collectionId));
  if (songs.length > 0) await tx.insert(collectionItems).values(songs.map((song, position) => ({ collectionId, position, ...song })));
  await touch(tx, collectionId, now);
}

async function touch(tx: Tx, collectionId: string, now: Date) {
  await tx.update(collections).set({ updatedAt: now }).where(eq(collections.id, collectionId));
}

function empty(): Collection {
  return { name: DEFAULT_NAME, songs: [], limit: COLLECTION_LIMIT };
}
