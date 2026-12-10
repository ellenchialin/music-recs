import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { trendingResponse } from "../../server/contracts/trending";
import { E2E_DATABASE_URL } from "../e2e/outside-world";
import { jsonOf } from "./contract";

// The new-visitor limit counts every request from this machine's one address, so this file runs in
// its own Playwright project, after the api files (which reset those counts as they go)

const sql = postgres(E2E_DATABASE_URL, { max: 1, onnotice: () => {} });

test.afterAll(async () => {
  await sql.end();
});

// From the review (S1): 30 cookieless saves from one address put a song at #1
test("one address can't make a crowd of new visitors to push a song onto the list", async ({ playwright, request }) => {
  await sql`delete from rate_limits where key like 'collection:%' or key like 'trending:%' or key like 'newVisitor:%'`;
  const [target] = await sql<{ mbid: string; itunesId: string }[]>`
    select artist_mbid as mbid, itunes_id as "itunesId" from mb_artist_songs
    where itunes_id is not null and title is not null order by artist_mbid desc offset 2 limit 1`;
  const statuses: number[] = [];
  for (let i = 0; i < 25; i++) {
    // A fresh context each time: no cookie, so every save asks for a new visitor
    const stranger = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
    statuses.push((await stranger.put(`/api/collection/songs/${target!.mbid}`)).status());
    await stranger.dispose();
  }

  const trending = await jsonOf(await request.get("/api/trending"), trendingResponse);

  expect(statuses.filter((s) => s === 200)).toHaveLength(20);
  expect(statuses.slice(20)).toEqual([429, 429, 429, 429, 429]);
  expect(trending.songs.map((s) => s.itunesId)).not.toContain(Number(target!.itunesId));
});
