import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { collectionItems } from "../db/schema";

// The songs saved most this week, counted from the collections themselves: each saved row is one
// visitor's save (one collection per visitor, a song at most once in it), and a removed song no
// longer counts

export const TRENDING_LIMIT = 10;
const WINDOW_MS = 7 * 24 * 3600 * 1000;
// One visitor alone can't put a song on the list
const MIN_SAVES = 2;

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

type Row = {
  itunes_id: number | string;
  saves: number;
  last_saved_at: Date | string;
  artist_mbid: string;
  artist: string;
  title: string;
  preview_url: string | null;
  artwork_url: string | null;
};

// Count first, then look up the details of the ten winners only: taking the latest title and
// preview of every song in the window with array_agg sorted and spilled 78,000 rows to disk on each
// request (about 110 ms at a million saves, against about 50). Exported so
// scripts/explain-collections.ts measures this exact query
export function trendingQuery(since: Date) {
  const ci = collectionItems;
  return sql`
    with counted as (
      select ${ci.itunesId} as itunes_id, count(*)::int as saves, max(${ci.addedAt}) as last_saved_at
      from ${ci}
      -- As text: a raw query passes parameters as they are, and the driver takes no Date
      where ${ci.addedAt} >= ${since.toISOString()}::timestamptz
      group by ${ci.itunesId}
      having count(*) >= ${MIN_SAVES}
      -- The iTunes ID last, so equal songs keep one order between requests
      order by saves desc, last_saved_at desc, itunes_id
      limit ${TRENDING_LIMIT}
    )
    -- The copy saved last: the song cache may have refreshed between saves
    select counted.*, latest.*
    from counted
    cross join lateral (
      select ${ci.artistMbid} as artist_mbid, ${ci.artist} as artist, ${ci.title} as title,
             ${ci.previewUrl} as preview_url, ${ci.artworkUrl} as artwork_url
      from ${ci}
      where ${ci.itunesId} = counted.itunes_id and ${ci.addedAt} = counted.last_saved_at
      limit 1
    ) latest
    order by counted.saves desc, counted.last_saved_at desc, counted.itunes_id`;
}

export async function getTrending({ db, now }: { db: Db; now: Date }): Promise<{ since: string; songs: TrendingSong[] }> {
  const since = new Date(now.getTime() - WINDOW_MS);
  const rows = await db.execute<Row>(trendingQuery(since));
  return {
    since: since.toISOString(),
    // Raw rows: bigint and timestamps may arrive as strings
    songs: rows.map((r) => ({
      itunesId: Number(r.itunes_id),
      artistMbid: r.artist_mbid,
      artist: r.artist,
      title: r.title,
      previewUrl: r.preview_url,
      artworkUrl: r.artwork_url,
      saves: r.saves,
      lastSavedAt: new Date(r.last_saved_at).toISOString(),
    })),
  };
}
