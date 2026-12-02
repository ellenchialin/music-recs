import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "../../server/db/client";
import type { ItunesClient } from "../../server/itunes/client";
import { getArtist } from "../../server/cache/lastfm";
import { getTagChart } from "../../server/cache/tag-charts";
import { getArtistTrack } from "../../server/cache/tracks";
import { createLastfmClient, type LastfmClient } from "../../server/lastfm/client";
import type { ListenbrainzClient } from "../../server/listenbrainz/client";
import type { MusicbrainzClient } from "../../server/musicbrainz/client";
import info from "../../server/lastfm/fixtures/info-radiohead.json" with { type: "json" };
import similar from "../../server/lastfm/fixtures/similar-radiohead.json" with { type: "json" };
import { getRecommendations, type RecommendationCard } from "../../server/services/recommendations";
import { getRecommendationsV3 } from "../../server/services/recommendations-v3";
import { pickTopTag } from "../../server/utils/blind-test";
import { normalizeArtistName } from "../../shared/utils/normalize-artist-name";
import { prepareDatabase } from "../setup/db-global-setup";
import { E2E_DATABASE_URL, FAKE_LASTFM_API_KEY, RADIOHEAD, assertLocalDatabase, previewUrl } from "./outside-world";

// Fills the cache tables by running the real cache functions against fake clients, so the
// server under test finds everything in Postgres and never needs MusicBrainz, ListenBrainz,
// Last.fm or iTunes. Recommendations run on v3 (MBIDs); the Taste Check still runs on v2 (names)
// until phase 6 of docs/plans/replace-lastfm.md, so both are seeded
export default async function setup() {
  assertLocalDatabase(E2E_DATABASE_URL);
  await prepareDatabase(E2E_DATABASE_URL);
  // getDb() reads this lazily, on first use below
  process.env.DATABASE_URL = E2E_DATABASE_URL;
  const db = getDb();
  try {
    // Start clean each run, including rate-limit counts. Every table in public, so new tables are
    // emptied too; drizzle's migration journal lives in its own schema and is kept
    await db.execute(sql`
      do $$ declare names text;
      begin
        select string_agg(format('%I', tablename), ', ') into names from pg_tables where schemaname = 'public';
        if names is not null then execute 'truncate ' || names || ' cascade'; end if;
      end $$`);

    await seedV3(db);

    const deps = { db, lastfm, itunes, now: new Date() };
    const level0 = await getRecommendations(deps, { seeds: ["Radiohead"] });
    assertComplete("Radiohead", level0.recommendations);

    // The slider: the further down the plain list, the more listeners, so Mainstream brings the
    // last record to the front
    level0.recommendations.forEach((r, i) => LISTENERS.set(normalizeArtistName(r.artist), (i + 1) * 1000));
    const mainstream = await getRecommendations(deps, { seeds: ["Radiohead"], popularity: "mainstream" });
    assertComplete("Radiohead, mainstream", mainstream.recommendations);

    // Explore from the first record, with the same exclude list the page sends
    const first = level0.recommendations[0]!.artist;
    const exclude = ["Radiohead", ...level0.recommendations.map((r) => r.artist)];
    const level1 = await getRecommendations(deps, { seeds: [first], exclude });
    assertComplete(`Explore from ${first}`, level1.recommendations);

    // The Taste Check's random picks: Radiohead's genre chart, and a track for every artist on it
    const controlTag = pickTopTag([(await getArtist(deps, "Radiohead")).tags])!;
    const chart = await getTagChart({ ...deps, lastfm: { getTagTopArtists: async () => CONTROL } }, controlTag);
    for (const artist of chart) await getArtistTrack(deps, artist);
  } finally {
    await db.$client.end();
  }
}

// The same three requests as v2 below, on MBIDs: the list, Mainstream, and one explored level
async function seedV3(db: ReturnType<typeof getDb>) {
  const deps = { db, musicbrainz, listenbrainz, itunes: itunesV3, now: new Date() };
  const level0 = await getRecommendationsV3(deps, { seeds: [RADIOHEAD.mbid] });
  assertComplete("v3 Radiohead", level0.recommendations);

  level0.recommendations.forEach((r, i) => LISTENERS_V3.set(r.mbid!, (i + 1) * 1000));
  const mainstream = await getRecommendationsV3(deps, { seeds: [RADIOHEAD.mbid], popularity: "mainstream" });
  assertComplete("v3 Radiohead, mainstream", mainstream.recommendations);

  const first = level0.recommendations[0]!.mbid!;
  const exclude = [RADIOHEAD.mbid, ...level0.recommendations.map((r) => r.mbid!)];
  const level1 = await getRecommendationsV3(deps, { seeds: [first], exclude });
  assertComplete(`v3 explore from ${level0.recommendations[0]!.artist}`, level1.recommendations);
}

// getRecommendations turns a failed preview into a card with an error instead of throwing, so
// check here rather than let the test fail later with a confusing symptom
function assertComplete(level: string, recommendations: RecommendationCard[]) {
  const missing = recommendations.filter((r) => r.preview.status !== "available").map((r) => r.artist);
  if (recommendations.length === 0 || missing.length > 0) {
    throw new Error(`E2E seed incomplete (${level}): ${recommendations.length} cards, no preview for ${missing.join(", ") || "-"}`);
  }
}

// Radiohead's info and similar artists come from the recorded fixtures, through the real client
// and its zod schemas
const fixtures: Record<string, unknown> = {
  "artist.getInfo": info.body,
  "artist.getSimilar": similar.body,
};
const recorded = createLastfmClient({
  apiKey: FAKE_LASTFM_API_KEY,
  fetch: async (input) => {
    const method = new URL(String(input)).searchParams.get("method")!;
    if (!(method in fixtures)) throw new Error(`No E2E fixture for ${method}`);
    return Response.json(fixtures[method]);
  },
});

// As many as a round looks up, so every one is cached whichever it picks
const CONTROL = Array.from({ length: 6 }, (_, i) => ({ name: `Chart Artist ${i + 1}`, mbid: null }));

// There are no fixtures for every recommended artist's top track, so each gets one made-up
// song whose preview is served by the tests
const TITLE = "E2E Song";
// Listener counts for the slider, filled in by the seed above
const LISTENERS = new Map<string, number>();

// Any other artist is a slider candidate or the one the test explores from: made-up info and
// twelve made-up similar artists, so the next level shows only new names
const isRadiohead = (name: string) => normalizeArtistName(name) === "radiohead";
const lastfm: Pick<LastfmClient, "getInfo" | "getSimilar" | "getTopTracks" | "searchArtists"> = {
  getInfo: async (name) => (isRadiohead(name) ? recorded.getInfo(name) : { name, mbid: null, listeners: LISTENERS.get(normalizeArtistName(name)) ?? 1000, tags: ["rock"] }),
  getSimilar: async (name, options) =>
    isRadiohead(name)
      ? recorded.getSimilar(name, options)
      : Array.from({ length: 12 }, (_, i) => ({ name: `${name} Circle ${i + 1}`, mbid: null, match: 1 - i / 20 })),
  getTopTracks: async () => [{ name: TITLE, mbid: null, playcount: 1, listeners: 1 }],
  searchArtists: async () => [],
};

const itunes: Pick<ItunesClient, "searchTracks"> = {
  // The term is "<artist> <title>"
  searchTracks: async (term) => {
    const artist = term.slice(0, -TITLE.length - 1);
    return [{ id: 1, name: TITLE, artist, album: null, previewUrl: previewUrl(artist), artworkUrl: null }];
  },
};

// v3's fake outside world. Radiohead's similar artists are the recorded Last.fm ones, so the list
// looks real; anyone else gets twelve made-up "<name> Circle n", so the next level shows only new
// names. Made-up artists get a stable fake MBID from their name
const fakeMbid = (name: string) => {
  const hex = createHash("sha1").update(name).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};
const NAMES = new Map<string, string>([[RADIOHEAD.mbid, RADIOHEAD.name]]);
const LISTENERS_V3 = new Map<string, number>();

const musicbrainz: Pick<MusicbrainzClient, "getArtists" | "getAppleMusicArtistId"> = {
  getArtists: async (mbids) =>
    new Map(
      mbids
        .filter((mbid) => NAMES.has(mbid))
        .map((mbid) => [mbid, { mbid, name: NAMES.get(mbid)!, disambiguation: null, score: 100, tags: ["rock"] }]),
    ),
  // No Apple Music links, so every artist is found by an iTunes artist search
  getAppleMusicArtistId: async () => null,
};

const listenbrainz: Pick<ListenbrainzClient, "getSimilar" | "getPopularity"> = {
  getSimilar: async (mbids) => {
    const bySeed = new Map<string, { mbid: string; name: string; disambiguation: null; score: number }[]>();
    for (const seed of mbids) {
      const names =
        seed === RADIOHEAD.mbid
          ? (await recorded.getSimilar(RADIOHEAD.name)).map((s) => s.name)
          : Array.from({ length: 12 }, (_, i) => `${NAMES.get(seed)} Circle ${i + 1}`);
      bySeed.set(
        seed,
        names.map((name, i) => {
          const mbid = fakeMbid(name);
          NAMES.set(mbid, name);
          return { mbid, name, disambiguation: null, score: 1000 - i * 10 };
        }),
      );
    }
    return bySeed;
  },
  getPopularity: async (mbids) => new Map(mbids.map((m) => [m, { listeners: LISTENERS_V3.get(m) ?? 1000, listens: 1 }])),
};

// iTunes artist IDs by name, and back
const ITUNES_IDS = new Map<string, number>();
const itunesId = (name: string) => {
  if (!ITUNES_IDS.has(name)) ITUNES_IDS.set(name, ITUNES_IDS.size + 1);
  return ITUNES_IDS.get(name)!;
};
const itunesName = (id: number) => [...ITUNES_IDS].find(([, i]) => i === id)![0];
const itunesV3: Pick<ItunesClient, "searchArtists" | "lookupSongs"> = {
  searchArtists: async (term) => [{ id: itunesId(term), name: term, genre: "Rock" }],
  lookupSongs: async (artistIds) =>
    artistIds.map((artistId, i) => {
      const artist = itunesName(artistId);
      return { id: i + 1, name: TITLE, artist, album: null, previewUrl: previewUrl(artist), artworkUrl: null, artistId };
    }),
};
