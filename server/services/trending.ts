import { and, asc, desc, eq, gte, sql, type AnyColumn } from "drizzle-orm";
import type { Db } from "../db/client";
import { collectionItems, collections, visitors } from "../db/schema";

// The songs saved most this week, counted from the collections themselves: each saved row is one
// visitor's save (one collection per visitor, a song at most once in it), and a removed song no
// longer counts. Saves by visitors less than a day old don't count

export const TRENDING_LIMIT = 10;
const WINDOW_MS = 7 * 24 * 3600 * 1000;
// One visitor alone can't put a song on the list
const MIN_SAVES = 2;
// A save counts only if its visitor existed this long before it. Without accounts a visitor is a
// cookie, and each cookieless save makes a new one, so a script could otherwise be a crowd in a
// second (review S1). Waiting a day makes fresh cookies useless for that; the new-visitor rate
// limit bounds how many a script can set aside to age
const VISITOR_MIN_AGE = sql`interval '1 day'`;

export type TrendingSong = {
  itunesId: number;
  artistMbid: string;
  artist: string;
  title: string;
  previewUrl: string | null;
  artworkUrl: string | null;
  saves: number;
  lastSavedAt: string;
};

// The latest save's copy of a column: copies differ when the song cache refreshed between saves
const latest = <T>(column: AnyColumn) =>
  sql<T>`(array_agg(${column} order by ${collectionItems.addedAt} desc))[1]`;

export async function getTrending({ db, now }: { db: Db; now: Date }): Promise<{ since: string; songs: TrendingSong[] }> {
  const since = new Date(now.getTime() - WINDOW_MS);
  const saves = sql<number>`count(*)::int`;
  const lastSavedAt = sql<Date>`max(${collectionItems.addedAt})`.mapWith(collectionItems.addedAt);
  const rows = await db
    .select({
      itunesId: collectionItems.itunesId,
      artistMbid: latest<string>(collectionItems.artistMbid),
      artist: latest<string>(collectionItems.artist),
      title: latest<string>(collectionItems.title),
      previewUrl: latest<string | null>(collectionItems.previewUrl),
      artworkUrl: latest<string | null>(collectionItems.artworkUrl),
      saves,
      lastSavedAt,
    })
    .from(collectionItems)
    .innerJoin(collections, eq(collections.id, collectionItems.collectionId))
    .innerJoin(visitors, eq(visitors.id, collections.visitorId))
    .where(and(gte(collectionItems.addedAt, since), sql`${collectionItems.addedAt} >= ${visitors.createdAt} + ${VISITOR_MIN_AGE}`))
    .groupBy(collectionItems.itunesId)
    .having(sql`count(*) >= ${MIN_SAVES}`)
    // The iTunes ID last, so equal songs keep one order between requests
    .orderBy(desc(saves), desc(lastSavedAt), asc(collectionItems.itunesId))
    .limit(TRENDING_LIMIT);
  return { since: since.toISOString(), songs: rows.map((r) => ({ ...r, lastSavedAt: r.lastSavedAt.toISOString() })) };
}
