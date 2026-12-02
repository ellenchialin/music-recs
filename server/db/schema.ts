import { sql } from "drizzle-orm";
import { POPULARITY_SETTINGS } from "../../shared/types/popularity";
import { bigint, boolean, check, index, integer, pgTable, primaryKey, real, text, timestamp, uuid } from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// Anonymous visitors. The server generates the id for the cookie.
// Deliberately no IP or User-Agent: nothing identifies a person except this random id
export const visitors = pgTable("visitors", {
  id: uuid("id").primaryKey(),
  createdAt: createdAt(),
});

// Cached Last.fm artists, refetched after 30 days
export const artists = pgTable(
  "artists",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    // For display, in Last.fm's casing
    name: text("name").notNull(),
    // For matching: "Radiohead" and "radiohead " are the same artist
    nameNorm: text("name_norm").notNull().unique(),
    // MusicBrainz ID; many lesser-known artists have none, so it can't be the key
    mbid: text("mbid"),
    listeners: integer("listeners"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
    // Similar artists come from another call; null = never fetched
    similarFetchedAt: timestamp("similar_fetched_at", { withTimezone: true }),
  },
  (t) => [check("artists_listeners_non_negative", sql`${t.listeners} >= 0`)],
);

// An artist's similar list, replaced as a whole when stale. The similar side stores only name and
// match, not a reference to artists, to avoid dozens of extra API calls
export const artistSimilar = pgTable(
  "artist_similar",
  {
    artistId: integer("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    nameNorm: text("name_norm").notNull(),
    mbid: text("mbid"),
    match: real("match").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.artistId, t.nameNorm] }),
    check("artist_similar_match_range", sql`${t.match} between 0 and 1`),
  ],
);

// One track per artist: Last.fm's top track plus the iTunes preview and cover. Keyed by name because
// recommended artists may not be in `artists`. A null preview means "checked, none found"
export const tracks = pgTable("tracks", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  artistName: text("artist_name").notNull(),
  artistNameNorm: text("artist_name_norm").notNull().unique(),
  title: text("title").notNull(),
  // iTunes trackIds are close to the int limit
  itunesId: bigint("itunes_id", { mode: "number" }),
  // iTunes preview URLs don't expire
  previewUrl: text("preview_url"),
  artworkUrl: text("artwork_url"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

// Cached Last.fm genre charts, where the Taste Check draws its random picks from. Keyed by the
// tag with case and punctuation dropped, so "J-Pop" and "jpop" share a chart. Refetched after 30 days
export const tagCharts = pgTable("tag_charts", {
  tagKey: text("tag_key").primaryKey(),
  // Names in chart order; nothing else about these artists is needed
  artists: text("artists").array().notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
});

// Artists from MusicBrainz and ListenBrainz, keyed by MBID: names are ambiguous (two Steve Lacys),
// MBIDs aren't. Replaces `artists` once v3 ships; the Last.fm tables stay for v2 until then.
// Rows also come from similar lists, with only name and disambiguation, so each source has its own
// fetched-at (null = never fetched)
export const mbArtists = pgTable(
  "mb_artists",
  {
    mbid: uuid("mbid").primaryKey(),
    name: text("name").notNull(),
    // For type-ahead from our own table; not unique
    nameNorm: text("name_norm").notNull(),
    // MusicBrainz's line telling same-name artists apart ("US jazz saxophonist")
    disambiguation: text("disambiguation"),
    // MusicBrainz community tags, most votes first
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    infoFetchedAt: timestamp("info_fetched_at", { withTimezone: true }),
    // ListenBrainz's count of users who listened
    listeners: integer("listeners"),
    listenersFetchedAt: timestamp("listeners_fetched_at", { withTimezone: true }),
    similarFetchedAt: timestamp("similar_fetched_at", { withTimezone: true }),
  },
  (t) => [index("mb_artists_name_norm").on(t.nameNorm), check("mb_artists_listeners_non_negative", sql`${t.listeners} >= 0`)],
);

// A genre's most-listened artists, for the Taste Check's control songs and the By vibe agent:
// MusicBrainz's artists carrying the tag, ranked by ListenBrainz listeners. Replaces tag_charts
// (names from Last.fm) once v2 is gone
export const mbTagCharts = pgTable("mb_tag_charts", {
  // The tag as searched, trimmed and lowercased; not tagKey(), which would merge "rb" and "r&b"
  tagKey: text("tag_key").primaryKey(),
  // Chart order; each is a row in mb_artists
  artistMbids: uuid("artist_mbids").array().notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
});

// An artist's ListenBrainz similar list, replaced as a whole when stale. Both sides are rows in
// mb_artists, so names come from there
export const mbArtistSimilar = pgTable(
  "mb_artist_similar",
  {
    artistMbid: uuid("artist_mbid")
      .notNull()
      .references(() => mbArtists.mbid, { onDelete: "cascade" }),
    similarMbid: uuid("similar_mbid")
      .notNull()
      .references(() => mbArtists.mbid, { onDelete: "cascade" }),
    // ListenBrainz's score scaled per list: the best match is 1
    match: real("match").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.artistMbid, t.similarMbid] }),
    check("mb_artist_similar_match_range", sql`${t.match} between 0 and 1`),
  ],
);

// One song per artist for v3's records, found in two steps: the iTunes artist ID (from MusicBrainz's
// Apple Music link, or an iTunes artist search), then that artist's songs. Each step has its own
// fetched-at, so a failed song lookup keeps the first step's answer. Replaces `tracks` once v3
// ships. Null song fields with a song_fetched_at mean "checked, nothing found"; both steps are
// refetched after 30 days like the rest
export const mbArtistSongs = pgTable("mb_artist_songs", {
  artistMbid: uuid("artist_mbid")
    .primaryKey()
    .references(() => mbArtists.mbid, { onDelete: "cascade" }),
  // iTunes IDs are close to the int limit. null = iTunes doesn't have this artist
  itunesArtistId: bigint("itunes_artist_id", { mode: "number" }),
  // When the iTunes artist was found
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  title: text("title"),
  itunesId: bigint("itunes_id", { mode: "number" }),
  previewUrl: text("preview_url"),
  artworkUrl: text("artwork_url"),
  // null = the song hasn't been looked up yet (or the lookup failed)
  songFetchedAt: timestamp("song_fetched_at", { withTimezone: true }),
});

// Rate-limit counts, one row per key ("api:ip hash") per window. In Postgres because serverless
// instances don't share memory. Only salted IP hashes are stored
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull(),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] }), check("rate_limits_count_positive", sql`${t.count} > 0`)],
);

// One blind-test round: three songs played without names, rated 1–5, then revealed
export const blindTests = pgTable(
  "blind_tests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitorId: uuid("visitor_id")
      .notNull()
      .references(() => visitors.id, { onDelete: "cascade" }),
    seeds: text("seeds").array().notNull(),
    algoVersion: text("algo_version").notNull(),
    // The slider setting the recommended songs were ranked with; rounds from before the slider
    // were all the plain ranking
    popularity: text("popularity", { enum: POPULARITY_SETTINGS }).notNull().default("balanced"),
    // The genre the control songs came from
    controlTag: text("control_tag").notNull(),
    createdAt: createdAt(),
    // null until rated; a round can be rated once
    ratedAt: timestamp("rated_at", { withTimezone: true }),
  },
  (t) => [check("blind_tests_popularity_known", sql`${t.popularity} in ('obscure', 'balanced', 'mainstream')`)],
);

// The round's songs. is_recommended never leaves the server before the round is rated
export const blindTestItems = pgTable(
  "blind_test_items",
  {
    testId: uuid("test_id")
      .notNull()
      .references(() => blindTests.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    artist: text("artist").notNull(),
    title: text("title").notNull(),
    previewUrl: text("preview_url").notNull(),
    isRecommended: boolean("is_recommended").notNull(),
    rating: integer("rating"),
  },
  (t) => [
    primaryKey({ columns: [t.testId, t.position] }),
    check("blind_test_items_rating_range", sql`${t.rating} between 1 and 5`),
  ],
);


// LLM-written reasons, one per seed set + recommended artist. seed_key is the normalized seeds,
// sorted and joined, so "Kokoroko, Tame Impala" and the reverse share reasons. prompt_version is in
// the key so a changed prompt ignores old reasons. A null reason means the model wasn't sure; it's
// cached too, so we don't pay to ask again
export const reasonCache = pgTable(
  "reason_cache",
  {
    seedKey: text("seed_key").notNull(),
    artistNorm: text("artist_norm").notNull(),
    promptVersion: text("prompt_version").notNull(),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.seedKey, t.artistNorm, t.promptVersion] })],
);
