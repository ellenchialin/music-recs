import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { mbArtistSimilar, mbArtists } from "../db/schema";
import type { ListenbrainzClient } from "../listenbrainz/client";
import type { MusicbrainzClient } from "../musicbrainz/client";
import { isFresh } from "../utils/is-fresh";
import { scaleScores } from "../utils/scale-scores";
import { validMbids } from "../../shared/utils/mbid-batches";
import { normalizeArtistName } from "../../shared/utils/normalize-artist-name";

// Cache-aside for MusicBrainz and ListenBrainz data by MBID, like cache/lastfm.ts for names: read
// Postgres, call the API only for what's missing or stale, write back. Each function takes a whole
// list so one API call covers every stale artist

type Deps = {
  db: Db;
  musicbrainz: Pick<MusicbrainzClient, "getArtists">;
  listenbrainz: Pick<ListenbrainzClient, "getSimilar" | "getPopularity">;
  now: Date;
};

export type MbArtist = typeof mbArtists.$inferSelect;
export type CachedSimilar = { mbid: string; name: string; disambiguation: string | null; match: number };

// Name, disambiguation and tags. MBIDs MusicBrainz doesn't know are left out
export async function getArtistsByMbid({ db, musicbrainz, now }: Pick<Deps, "db" | "musicbrainz" | "now">, mbids: string[]) {
  const wanted = validMbids(mbids);
  const found = new Map<string, MbArtist>();
  if (wanted.length === 0) return found;

  const cached = await db.select().from(mbArtists).where(inArray(mbArtists.mbid, wanted));
  for (const row of cached) if (isFresh(row.infoFetchedAt, now)) found.set(row.mbid, row);

  const stale = wanted.filter((m) => !found.has(m));
  if (stale.length > 0) {
    const fetched = [...(await musicbrainz.getArtists(stale)).values()].filter((a) => stale.includes(a.mbid));
    if (fetched.length > 0) {
      const rows = await db
        .insert(mbArtists)
        .values(
          fetched.map((a) => ({
            mbid: a.mbid,
            name: a.name,
            nameNorm: normalizeArtistName(a.name),
            disambiguation: a.disambiguation,
            tags: a.tags,
            infoFetchedAt: now,
          })),
        )
        // Upsert: the row may exist from a similar list, or a concurrent lookup
        .onConflictDoUpdate({
          target: mbArtists.mbid,
          set: {
            name: sql`excluded.name`,
            nameNorm: sql`excluded.name_norm`,
            disambiguation: sql`excluded.disambiguation`,
            tags: sql`excluded.tags`,
            infoFetchedAt: sql`excluded.info_fetched_at`,
          },
        })
        .returning();
      for (const row of rows) found.set(row.mbid, row);
    }
  }
  return found;
}

// Each seed's similar artists, best first, scores scaled so each list's best is 1. Seeds come from
// getArtistsByMbid, so their rows exist
export async function getSimilarArtists(
  { db, listenbrainz, now }: Pick<Deps, "db" | "listenbrainz" | "now">,
  seeds: MbArtist[],
): Promise<Map<string, CachedSimilar[]>> {
  // Sorted so every transaction locks seeds in the same order: two requests refreshing the same
  // seeds in opposite order would otherwise each wait on the other's rows (deadlock, one fails)
  const stale = seeds.filter((s) => !isFresh(s.similarFetchedAt, now)).sort((a, b) => a.mbid.localeCompare(b.mbid));
  if (stale.length > 0) {
    const lists = await listenbrainz.getSimilar(stale.map((s) => s.mbid));
    // One transaction, so we never end up with a fresh timestamp and an empty list
    await db.transaction(async (tx) => {
      for (const seed of stale) {
        const list = lists.get(seed.mbid) ?? [];
        if (list.length > 0) {
          // Similar artists become rows of their own (name only until looked up), which the
          // foreign key needs and type-ahead can search. Existing rows keep their looked-up data
          await tx
            .insert(mbArtists)
            .values(list.map((a) => ({ mbid: a.mbid, name: a.name, nameNorm: normalizeArtistName(a.name), disambiguation: a.disambiguation })))
            .onConflictDoNothing();
        }
        await tx.delete(mbArtistSimilar).where(eq(mbArtistSimilar.artistMbid, seed.mbid));
        const matches = scaleScores(list.map((a) => a.score));
        if (list.length > 0) {
          await tx
            .insert(mbArtistSimilar)
            .values(list.map((a, i) => ({ artistMbid: seed.mbid, similarMbid: a.mbid, match: matches[i]! })))
            .onConflictDoNothing();
        }
        await tx.update(mbArtists).set({ similarFetchedAt: now }).where(eq(mbArtists.mbid, seed.mbid));
      }
    });
  }

  const bySeed = new Map<string, CachedSimilar[]>(seeds.map((s) => [s.mbid, []]));
  if (seeds.length === 0) return bySeed;
  const rows = await db
    .select({
      seed: mbArtistSimilar.artistMbid,
      mbid: mbArtists.mbid,
      name: mbArtists.name,
      disambiguation: mbArtists.disambiguation,
      match: mbArtistSimilar.match,
    })
    .from(mbArtistSimilar)
    .innerJoin(mbArtists, eq(mbArtists.mbid, mbArtistSimilar.similarMbid))
    .where(inArray(mbArtistSimilar.artistMbid, seeds.map((s) => s.mbid)))
    .orderBy(desc(mbArtistSimilar.match), asc(mbArtists.nameNorm));
  for (const { seed, ...artist } of rows) bySeed.get(seed)?.push(artist);
  return bySeed;
}

// ListenBrainz listener counts for artists already stored (seeds or similar artists). null means
// ListenBrainz has no count; that's remembered too
export async function getListeners(
  { db, listenbrainz, now }: Pick<Deps, "db" | "listenbrainz" | "now">,
  mbids: string[],
): Promise<Map<string, number | null>> {
  const wanted = validMbids(mbids);
  if (wanted.length === 0) return new Map();
  const rows = await db
    .select({ mbid: mbArtists.mbid, listeners: mbArtists.listeners, fetchedAt: mbArtists.listenersFetchedAt })
    .from(mbArtists)
    .where(inArray(mbArtists.mbid, wanted));
  const listeners = new Map(rows.map((r) => [r.mbid, r.listeners]));

  const stale = rows.filter((r) => !isFresh(r.fetchedAt, now)).map((r) => r.mbid);
  if (stale.length > 0) {
    const counts = await listenbrainz.getPopularity(stale);
    for (const mbid of stale) listeners.set(mbid, counts.get(mbid)?.listeners ?? null);
    // One statement for the whole list: a candidate list can be a few hundred artists
    const values = sql.join(
      stale.map((mbid) => sql`(${mbid}::uuid, ${listeners.get(mbid)}::integer)`),
      sql`, `,
    );
    await db.execute(sql`
      update ${mbArtists} set listeners = v.listeners, listeners_fetched_at = ${now.toISOString()}::timestamptz
      from (values ${values}) as v(mbid, listeners)
      where ${mbArtists.mbid} = v.mbid
    `);
  }
  return listeners;
}
