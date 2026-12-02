import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import type { ItunesClient } from "../itunes/client";
import { LastfmError, type LastfmClient } from "../lastfm/client";
import { withItunesBudget, withLastfmBudget } from "./external-budget";
import { RATE_LIMITS, hitRateLimit } from "./rate-limit";
import { previewsQuery } from "./recommendations-query";
import { streamPreviews } from "./recommendations";

const db = getDb();
const now = new Date("2026-11-20T12:00:10Z");

beforeEach(async () => {
  await db.execute(sql`truncate rate_limits`);
  await db.execute(sql`truncate tracks`);
});

// One visitor (one IP bucket) sends /api/previews as fast as its per-IP limit allows, each request
// carrying a full page of made-up artist names. Unknown artists fail on Last.fm (code 6) and are
// never cached, so every request costs fresh Last.fm calls
describe("/api/previews abuse by a single visitor", () => {
  it("cannot use up the site-wide Last.fm budget on its own", async () => {
    let lastfmCalls = 0;
    const realLastfm: Pick<LastfmClient, "getTopTracks"> = {
      getTopTracks: async () => {
        lastfmCalls++;
        throw new LastfmError("The artist you supplied could not be found", 200, 6);
      },
    };
    const budgetDeps = { db, now: () => now };
    const lastfm = withLastfmBudget(realLastfm, budgetDeps);
    const itunes = withItunesBudget<Pick<ItunesClient, "searchTracks">>({ searchTracks: async () => [] }, budgetDeps);

    let request = 0;
    for (;;) {
      const { artists } = previewsQuery.parse({ artist: Array.from({ length: 10 }, (_, i) => `junk-${request}-${i}`) });
      const allowed = await hitRateLimit({ db, now }, "previews:attacker-ip-hash", RATE_LIMITS.previews, artists.length);
      if (!allowed.allowed) break;
      await streamPreviews({ db, lastfm, itunes, now }, artists, () => {});
      request++;
    }
    const attackerCalls = lastfmCalls;

    // Another visitor, same minute: their recommendations need Last.fm
    let othersBlocked = false;
    try {
      await lastfm.getTopTracks("Tame Impala");
    } catch (err) {
      othersBlocked = err instanceof LastfmError && err.code === 29;
    }

    expect(attackerCalls).toBeLessThanOrEqual(RATE_LIMITS.previews.limit);
    expect(othersBlocked).toBe(false);
  });
});
