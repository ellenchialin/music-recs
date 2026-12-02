import { inArray, like } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { mbArtists, rateLimits } from "../db/schema";
import { createMusicbrainzClient } from "../musicbrainz/client";
import { searchArtistSuggestions } from "./artist-search";
import { visitorMusicbrainzFetch } from "./external-budget";
import { RATE_LIMITS, hitRateLimit } from "./rate-limit";
import { previewsQuery } from "./recommendations-query";
import { streamPreviewsV3 } from "./recommendations-v3";

// Found by the phase 5 review (S1, S2): one visitor, inside their own route limits, could spend the
// site's whole MusicBrainz budget (60 a minute) and lock everyone else out of search for the minute.
// The real client and budgets; only the network is fake

const db = getDb();
// A minute of its own, so the shared budget row doesn't collide with other test files
const now = new Date("2031-03-03T03:03:10Z");
const ATTACKER = "allowance-test-attacker";
const OTHER = "allowance-test-other";

// MusicBrainz answering normally: no search results, no Apple Music link
const fakeMusicbrainzFetch = async (input: string | URL | Request) => {
  const url = new URL(String(input));
  if (url.searchParams.get("inc") === "url-rels") return Response.json({ relations: [] });
  return Response.json({ artists: [] });
};

let requests = 0;
const musicbrainzFor = (visitor: string) =>
  createMusicbrainzClient({
    fetch: visitorMusicbrainzFetch(
      {
        db,
        now: () => now,
        fetch: async (input) => {
          requests++;
          return fakeMusicbrainzFetch(input);
        },
      },
      visitor,
    ),
  });
const noListeners = { getPopularity: async () => new Map() };

const knownMbids = Array.from({ length: 60 }, (_, i) => `a110a000-0000-4000-8000-${String(i).padStart(12, "0")}`);

afterEach(async () => {
  requests = 0;
  await db.delete(rateLimits).where(like(rateLimits.key, "%allowance-test-%"));
  await db.delete(rateLimits).where(inArray(rateLimits.key, ["budget:musicbrainz", "budget:listenbrainz"]));
  await db.delete(mbArtists).where(inArray(mbArtists.mbid, knownMbids));
});

describe("each visitor's share of the site-wide MusicBrainz budget", () => {
  it("type-ahead: one visitor's searches, all within their search limit, leave MusicBrainz to others", async () => {
    const attacker = { db, now, musicbrainz: musicbrainzFor(ATTACKER), listenbrainz: noListeners };
    for (let i = 0; ; i++) {
      if (!(await hitRateLimit({ db, now }, `search:${ATTACKER}`, RATE_LIMITS.search)).allowed) break;
      // Distinct text each time, so the route's day cache never hits
      await searchArtistSuggestions(attacker, `zzq${i}`).catch(() => []);
    }

    expect(requests).toBe(15);
    const other = { db, now, musicbrainz: musicbrainzFor(OTHER), listenbrainz: noListeners };
    await expect(searchArtistSuggestions(other, "Radiohead")).resolves.toEqual([]);
  });

  it("refuses a visitor over their allowance with MusicBrainz's 429", async () => {
    const attacker = { db, now, musicbrainz: musicbrainzFor(ATTACKER), listenbrainz: noListeners };
    for (let i = 0; i < 15; i++) await searchArtistSuggestions(attacker, `zzq${i}`);
    await expect(searchArtistSuggestions(attacker, "zzq-one-more")).rejects.toMatchObject({ name: "MusicbrainzError", status: 429 });
  });

  it("previews: one visitor's Apple Music link lookups leave MusicBrainz to others", async () => {
    // Name-only rows, as every similar list and every type-ahead search stores them
    await db
      .insert(mbArtists)
      .values(knownMbids.map((mbid, i) => ({ mbid, name: `Similar ${i}`, nameNorm: `similar ${i}` })))
      .onConflictDoNothing();
    const attacker = {
      db,
      now,
      musicbrainz: musicbrainzFor(ATTACKER),
      listenbrainz: { getSimilar: async () => new Map(), ...noListeners },
      itunes: { searchArtists: async () => [], lookupSongs: async () => [] },
    };
    for (let page = 0; page < knownMbids.length / 10; page++) {
      const { artists } = previewsQuery.parse({ artist: knownMbids.slice(page * 10, page * 10 + 10) });
      if (!(await hitRateLimit({ db, now }, `previews:${ATTACKER}`, RATE_LIMITS.previews, artists.length)).allowed) break;
      await streamPreviewsV3(attacker, artists, () => {});
    }

    expect(requests).toBe(15);
    const other = { db, now, musicbrainz: musicbrainzFor(OTHER), listenbrainz: noListeners };
    await expect(searchArtistSuggestions(other, "Radiohead")).resolves.toEqual([]);
  });
});
