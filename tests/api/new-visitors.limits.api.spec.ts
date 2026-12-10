import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { E2E_DATABASE_URL } from "../e2e/outside-world";

// Limits that count every request from this machine's one address, so this file runs in its own
// Playwright project, after the api files (which reset those counts as they go)

const sql = postgres(E2E_DATABASE_URL, { max: 1, onnotice: () => {} });

test.afterAll(async () => {
  await sql.end();
});

// From the review of trending (S1): a save without a cookie makes a new visitor, and trending counts
// visitors. One address may make 20 an hour, so it can't mint a crowd (or fill the database)
test("one address can make at most 20 new visitors an hour", async ({ playwright }) => {
  await sql`delete from rate_limits where key like 'collection:%' or key like 'newVisitor:%'`;
  const [target] = await sql<{ mbid: string }[]>`
    select artist_mbid as mbid from mb_artist_songs
    where itunes_id is not null and title is not null order by artist_mbid desc offset 2 limit 1`;
  const statuses: number[] = [];
  for (let i = 0; i < 25; i++) {
    // A fresh context each time: no cookie, so every save asks for a new visitor
    const stranger = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
    statuses.push((await stranger.put(`/api/collection/songs/${target!.mbid}`)).status());
    await stranger.dispose();
  }

  expect(statuses.filter((s) => s === 200)).toHaveLength(20);
  expect(statuses.slice(20)).toEqual([429, 429, 429, 429, 429]);
});

// A 429 is one address's answer: cached at the CDN, everyone would get it for a minute
test("a 429 from trending isn't cached for everyone", async ({ request }) => {
  await sql`delete from rate_limits where key like 'trending:%'`;
  let res = await request.get("/api/trending");
  for (let i = 0; i < 40 && res.status() !== 429; i++) res = await request.get("/api/trending");

  expect(res.status()).toBe(429);
  expect(res.headers()["cache-control"] ?? "").not.toMatch(/public|s-maxage/);
});
