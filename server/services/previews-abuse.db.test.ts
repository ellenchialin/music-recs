import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { RATE_LIMITS, hitRateLimit } from "./rate-limit";
import { previewsQuery } from "./recommendations-query";
import { streamPreviewsV3 } from "./recommendations-v3";

const db = getDb();
const now = new Date("2026-11-20T12:00:10Z");

beforeEach(async () => {
  await db.execute(sql`truncate rate_limits, mb_artists cascade`);
});

// One visitor (one IP bucket) sends /api/previews as fast as its per-IP limit allows, each request
// carrying a full page of made-up MBIDs
describe("/api/previews abuse by a single visitor", () => {
  it("spends nothing outside: MBIDs we don't know aren't looked up anywhere", async () => {
    let external = 0;
    const count = async () => {
      external++;
      return [];
    };
    const deps = {
      db,
      now,
      musicbrainz: { getArtists: async () => (external++, new Map()), getAppleMusicArtistId: async () => (external++, null) },
      listenbrainz: { getSimilar: async () => (external++, new Map()), getPopularity: async () => (external++, new Map()) },
      itunes: { searchArtists: count, lookupSongs: count },
    };

    let request = 0;
    for (;;) {
      const junk = Array.from({ length: 10 }, (_, i) => `00000000-0000-4000-8000-${String(request * 10 + i).padStart(12, "0")}`);
      const { artists } = previewsQuery.parse({ artist: junk });
      const allowed = await hitRateLimit({ db, now }, "previews:attacker-ip-hash", RATE_LIMITS.previews, artists.length);
      if (!allowed.allowed) break;
      await streamPreviewsV3(deps, artists, () => {});
      request++;
    }

    expect(request).toBeGreaterThan(0);
    expect(external).toBe(0);
  });
});
