import { sql } from "drizzle-orm";
import { POPULARITY_SETTINGS } from "../../shared/types/popularity";
import { bigint, boolean, check, index, integer, pgTable, primaryKey, real, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// Anonymous visitors. The server generates the id for the cookie.
// Deliberately no IP or User-Agent: nothing identifies a person except this random id
export const visitors = pgTable("visitors", {
  id: uuid("id").primaryKey(),
  createdAt: createdAt(),
});

// Artists from MusicBrainz and ListenBrainz, keyed by MBID: names are ambiguous (two Steve Lacys),
// MBIDs aren't. Rows also come from similar lists, with only name and disambiguation, so each
// source has its own fetched-at (null = never fetched)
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

// The worker's (api/) queue of artists to look up in MusicBrainz, at one request a second: those
// the app needed while MusicBrainz was busy, and those the worker finds stale. One row per artist
// while it waits, oldest first; the worker deletes it once looked up, or once retrying can't help
export const artistWarmRequests = pgTable("artist_warm_requests", {
  mbid: uuid("mbid")
    .primaryKey()
    .references(() => mbArtists.mbid, { onDelete: "cascade" }),
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  // Failed tries so far, and when the next may run: a temporary error waits 2, 4, 8, 16 s
  attempts: integer("attempts").notNull().default(0),
  runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
});

// A genre's most-listened artists, for the Taste Check's control songs and the By vibe agent:
// MusicBrainz's artists carrying the tag, ranked by ListenBrainz listeners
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

// A visitor's list of saved songs. Owned by the anonymous visitor, like blind tests.
// One per visitor for now (a deliberately small practice feature): the unique visitor_id is that
// rule, enforced even for two requests at once, and also the index for "this visitor's collection"
// and the FK's cascade delete. A separate table rather than a visitor_id on each song, so allowing
// more lists later is a constraint change, not a data migration
export const collections = pgTable(
  "collections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitorId: uuid("visitor_id")
      .notNull()
      .references(() => visitors.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("collections_visitor").on(t.visitorId),
    check("collections_name_length", sql`char_length(${t.name}) between 1 and 60`),
  ],
);

// A saved song, copied from mb_artist_songs when saved: the server looks it up by the artist's
// MBID instead of trusting a title or URL from the client, and the copy stays put when that cache
// refreshes. No FK to mb_artists for the same reason: cache rows may be deleted, saved songs may not.
// The primary key (collection_id, itunes_id) is the "no duplicates" rule and, through its leading
// column, the index for the FK and for loading one collection. At most 20 songs: unique positions
// within 0–19 leave room for 20 rows and no more, so the cap holds without locks
export const collectionItems = pgTable(
  "collection_items",
  {
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    itunesId: bigint("itunes_id", { mode: "number" }).notNull(),
    artistMbid: uuid("artist_mbid").notNull(),
    artist: text("artist").notNull(),
    title: text("title").notNull(),
    previewUrl: text("preview_url"),
    artworkUrl: text("artwork_url"),
    // 0-based order within the collection, 0–19
    position: integer("position").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.collectionId, t.itunesId] }),
    unique("collection_items_position").on(t.collectionId, t.position),
    // The Save button and its URL name the artist, so one song per artist: saving an artist whose
    // cached song changed since doesn't add a second song, and unsaving removes exactly one
    unique("collection_items_artist").on(t.collectionId, t.artistMbid),
    // Trending reads the last 7 days of saves. Rows arrive in time order, so this week's rows sit
    // together on disk and the index reads about a tenth of the pages a full scan does (measured
    // in scripts/explain-collections.ts)
    index("collection_items_added_at").on(t.addedAt),
    check("collection_items_position_range", sql`${t.position} between 0 and 19`),
  ],
);
