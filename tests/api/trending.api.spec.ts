import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { trendingResponse } from "../../server/contracts/trending";
import { E2E_DATABASE_URL } from "../e2e/outside-world";
import { jsonOf } from "./contract";

// GET /api/trending against the production build and music_e2e. Other tests save songs at the same
// time, so this one checks only its own song and the contract, not the whole list

const sql = postgres(E2E_DATABASE_URL, { max: 1, onnotice: () => {} });

test.afterAll(async () => {
  await sql.end();
});

// Artists the E2E seed gave a song, from the end of the list: the collection tests save from the start
async function cachedArtists(count: number) {
  const rows = await sql<{ mbid: string; itunesId: string }[]>`
    select artist_mbid as mbid, itunes_id as "itunesId" from mb_artist_songs
    where itunes_id is not null and title is not null order by artist_mbid desc limit ${count}`;
  return rows.map((r) => ({ mbid: r.mbid, itunesId: Number(r.itunesId) }));
}

test.beforeEach(async () => {
  await sql`delete from rate_limits where key like 'collection:%' or key like 'trending:%' or key like 'newVisitor:%'`;
});

test("a song two visitors saved this week is trending, in the documented shape", async ({ playwright, request }) => {
  const [artist] = await cachedArtists(1);
  for (let i = 0; i < 2; i++) {
    // Each request context has its own cookie jar: a new visitor each time
    const visitor = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
    expect((await visitor.put(`/api/collection/songs/${artist!.mbid}`)).status()).toBe(200);
    await visitor.dispose();
  }

  const res = await request.get("/api/trending");
  const trending = await jsonOf(res, trendingResponse);

  const song = trending.songs.find((s) => s.itunesId === artist!.itunesId);
  expect(song?.saves).toBeGreaterThanOrEqual(2);
  // The same list for everyone: the CDN keeps it a minute, browsers don't
  expect(res.headers()["cache-control"]).toBe("public, max-age=0, s-maxage=60, stale-while-revalidate=300");
});
