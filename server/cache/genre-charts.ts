import { eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { mbArtists, mbTagCharts } from "../db/schema";
import type { ListenbrainzClient } from "../listenbrainz/client";
import type { MusicbrainzClient } from "../musicbrainz/client";
import { isFresh } from "../utils/is-fresh";
import { normalizeArtistName } from "../../shared/utils/normalize-artist-name";
import { getListeners } from "./artists";

// Cache-aside for a genre's most-listened artists (v3's tag_charts): every Taste Check round needs
// one, and a chart barely moves in a month. MusicBrainz ranks a tag search by how well the tag
// matches, not by popularity, so one ListenBrainz call orders it

type Deps = {
  db: Db;
  musicbrainz: Pick<MusicbrainzClient, "searchByTag">;
  listenbrainz: Pick<ListenbrainzClient, "getPopularity">;
  now: Date;
};

export type ChartArtist = { mbid: string; name: string; tags: string[] };

// MusicBrainz's search returns at most 100; 50 leaves room after the seeds and records are removed
const SEARCHED = 50;

export async function getGenreChart(deps: Deps, tag: string): Promise<ChartArtist[]> {
  const { db, now } = deps;
  // Keyed by the tag as searched, not tagKey: MusicBrainz matches the tag literally, so "rb" and
  // "r&b" are different charts, and a By vibe lookup must not overwrite a Taste Check genre's.
  // Lowercase is safe: MusicBrainz stores every tag in lowercase
  const key = tag.trim().toLowerCase();
  const [cached] = await db.select().from(mbTagCharts).where(eq(mbTagCharts.tagKey, key));
  if (cached && isFresh(cached.fetchedAt, now)) return inOrder(db, cached.artistMbids);

  const found = await deps.musicbrainz.searchByTag(key, { limit: SEARCHED });
  // Not cached: it can't fill a round, and stored it would fail that genre's rounds for a month
  if (found.length === 0) return [];

  // The search returns the same name, disambiguation and tags as getArtistsByMbid's lookup, so
  // store them as that artist's info; sorted by MBID so concurrent rounds lock rows in one order
  const rows = [...found]
    .sort((a, b) => a.mbid.localeCompare(b.mbid))
    .map((a) => ({
      mbid: a.mbid,
      name: a.name,
      nameNorm: normalizeArtistName(a.name),
      disambiguation: a.disambiguation,
      tags: a.tags,
      infoFetchedAt: now,
    }));
  await db
    .insert(mbArtists)
    .values(rows)
    .onConflictDoUpdate({
      target: mbArtists.mbid,
      set: {
        name: sql`excluded.name`,
        nameNorm: sql`excluded.name_norm`,
        disambiguation: sql`excluded.disambiguation`,
        tags: sql`excluded.tags`,
        infoFetchedAt: sql`excluded.info_fetched_at`,
      },
    });

  // Most listeners first; unknown counts last, in MusicBrainz's order (sort is stable)
  const listeners = await getListeners(deps, found.map((a) => a.mbid));
  const chart = [...found].sort((a, b) => (listeners.get(b.mbid) ?? -1) - (listeners.get(a.mbid) ?? -1));

  const values = { artistMbids: chart.map((a) => a.mbid), fetchedAt: now };
  // Upsert so two rounds starting at once on a new genre don't hit the primary key
  await db.insert(mbTagCharts).values({ tagKey: key, ...values }).onConflictDoUpdate({ target: mbTagCharts.tagKey, set: values });
  return chart.map(({ mbid, name, tags }) => ({ mbid, name, tags }));
}

async function inOrder(db: Db, mbids: string[]): Promise<ChartArtist[]> {
  if (mbids.length === 0) return [];
  const rows = await db
    .select({ mbid: mbArtists.mbid, name: mbArtists.name, tags: mbArtists.tags })
    .from(mbArtists)
    .where(inArray(mbArtists.mbid, mbids));
  const byMbid = new Map(rows.map((r) => [r.mbid, r]));
  return mbids.flatMap((m) => (byMbid.has(m) ? [byMbid.get(m)!] : []));
}
