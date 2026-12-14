import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type APIResponse } from "@playwright/test";
import postgres from "postgres";
import { collectionResponse } from "../../server/contracts/collection";
import { E2E_DATABASE_URL } from "../e2e/outside-world";
import { expectError, jsonOf } from "./contract";

// Integration tests for /api/collection: real HTTP against the production build, the music_e2e
// database seeded by tests/e2e/global-setup.ts, and the real cookie, CSRF and rate-limit code.
// Each test's `request` has its own cookie jar, so each test is a new anonymous visitor.
// Every answer is also checked against its contract (./contract.ts)

const sql = postgres(E2E_DATABASE_URL, { max: 1, onnotice: () => {} });
let artists: { mbid: string; itunesId: number }[] = [];

test.beforeAll(async () => {
  // Artists the seed gave a song, as the recommendations page would show them
  const rows = await sql<{ mbid: string; itunesId: string }[]>`
    select artist_mbid as mbid, itunes_id as "itunesId" from mb_artist_songs
    where itunes_id is not null and title is not null order by artist_mbid limit 21`;
  artists = rows.map((r) => ({ mbid: r.mbid, itunesId: Number(r.itunesId) }));
  expect(artists, "the E2E seed should cache songs for at least 21 artists").toHaveLength(21);
});

test.beforeEach(async () => {
  // All tests come from one address; reset only this route's counts, not the browser tests'
  // newVisitor too: each test is a new visitor from the same address
  await sql`delete from rate_limits where key like 'collection:%' or key like 'newVisitor:%'`;
});

test.afterAll(async () => {
  await sql.end();
});

// The Save/Saved toggle: PUT and DELETE on the same URL, named by the artist on the card
const save = (request: APIRequestContext, artistMbid: string, headers?: Record<string, string>) =>
  request.put(`/api/collection/songs/${artistMbid}`, { headers });
const unsave = (request: APIRequestContext, artistMbid: string) => request.delete(`/api/collection/songs/${artistMbid}`);
const collectionOf = (response: APIResponse) => jsonOf(response, collectionResponse);
const songIds = async (response: APIResponse) => (await collectionOf(response)).songs.map((s) => s.itunesId);

test("an empty collection for a visitor without a cookie, and no cookie is set by reading", async ({ request }) => {
  const res = await request.get("/api/collection");

  expect(await collectionOf(res)).toEqual({ name: "Saved", songs: [], limit: 20 });
  expect(res.headers()["set-cookie"]).toBeUndefined();
});

// Every page asks for the collection on load, first visits included. Without a cookie the answer
// is a constant, so counting it in the rate limit was a Postgres write (and a Neon wake-up) for
// nothing (review S1, 2026-12-14)
test("reading without a cookie leaves nothing in the database", async ({ request }) => {
  for (let i = 0; i < 3; i++) expect((await request.get("/api/collection")).status()).toBe(200);

  expect(await sql`select key from rate_limits where key like 'collection:%'`).toEqual([]);
});

test("saving copies the song from the server's cache and starts an httpOnly visitor cookie", async ({ request }) => {
  const [artist] = artists;
  const res = await save(request, artist!.mbid);

  expect(res.headers()["set-cookie"]).toMatch(/visitor_id=[0-9a-f-]{36};.*HttpOnly/i);
  const body = await collectionOf(res);
  expect(body.songs).toEqual([
    expect.objectContaining({ itunesId: artist!.itunesId, artistMbid: artist!.mbid, title: "E2E Song", addedAt: expect.any(String) }),
  ]);
  expect(await songIds(await request.get("/api/collection"))).toEqual([artist!.itunesId]);
});

test("saving the same song twice keeps one copy", async ({ request }) => {
  await save(request, artists[0]!.mbid);
  const res = await save(request, artists[0]!.mbid);

  expect(res.status()).toBe(200);
  expect(await songIds(res)).toEqual([artists[0]!.itunesId]);
});

test("an artist without a cached song answers 422", async ({ request }) => {
  await expectError(await save(request, randomUUID()), 422);
});

test("a malformed artist ID answers 400", async ({ request }) => {
  await expectError(await save(request, "not-an-mbid"), 400);
});

test("the 21st song answers 409 and isn't saved", async ({ request }) => {
  for (const artist of artists.slice(0, 20)) expect((await save(request, artist.mbid)).status()).toBe(200);

  await expectError(await save(request, artists[20]!.mbid), 409);
  expect(await songIds(await request.get("/api/collection"))).toHaveLength(20);
});

test("unsaving answers with the rest, and unsaving again changes nothing", async ({ request }) => {
  for (const artist of artists.slice(0, 3)) await save(request, artist.mbid);
  const [a, b, c] = artists;

  const first = await unsave(request, b!.mbid);
  const again = await unsave(request, b!.mbid);

  expect(await songIds(first)).toEqual([a!.itunesId, c!.itunesId]);
  expect(await songIds(again)).toEqual([a!.itunesId, c!.itunesId]);
});

test("save, unsave, save again: the toggle ends where the last click left it", async ({ request }) => {
  const [artist] = artists;

  await save(request, artist!.mbid);
  await unsave(request, artist!.mbid);
  const res = await save(request, artist!.mbid);

  expect(await songIds(res)).toEqual([artist!.itunesId]);
});

test("another visitor neither sees nor removes my songs", async ({ request, playwright, baseURL }) => {
  await save(request, artists[0]!.mbid);
  const stranger = await playwright.request.newContext({ baseURL });

  try {
    expect((await (await stranger.get("/api/collection")).json()).songs).toEqual([]);
    await unsave(stranger, artists[0]!.mbid);
  } finally {
    await stranger.dispose();
  }

  expect(await songIds(await request.get("/api/collection"))).toEqual([artists[0]!.itunesId]);
});

test("a forged cookie can't plant songs that cookieless visitors see or change (review S1)", async ({ request, playwright, baseURL }) => {
  // The nil UUID is a valid UUID, so it passes as a visitor ID. Once it stood for "no visitor"
  const forged = { cookie: "visitor_id=00000000-0000-0000-0000-000000000000" };
  const stranger = await playwright.request.newContext({ baseURL });

  try {
    expect((await save(request, artists[0]!.mbid, forged)).status()).toBe(200);

    expect((await (await stranger.get("/api/collection")).json()).songs).toEqual([]);
    await unsave(stranger, artists[0]!.mbid);
    expect(await songIds(await request.get("/api/collection", { headers: forged }))).toEqual([artists[0]!.itunesId]);
  } finally {
    await stranger.dispose();
    await sql`delete from visitors where id = '00000000-0000-0000-0000-000000000000'`;
  }
});

test("a write from another site answers 403 and saves nothing (CSRF)", async ({ request }) => {
  await expectError(await save(request, artists[0]!.mbid, { origin: "https://evil.example" }), 403);
  expect((await (await request.get("/api/collection")).json()).songs).toEqual([]);
});

// With a cookie: a cookie-less read is a constant answer that isn't counted. Any well-formed one
// counts, so no save is needed (a save would make a new visitor, whose own hourly limit the
// browser tests running alongside share)
test("too many requests in a minute answer 429 with Retry-After", async ({ request }) => {
  const read = () => request.get("/api/collection", { headers: { cookie: `visitor_id=${randomUUID()}` } });
  let res = await read();
  for (let i = 0; i < 60 && res.status() !== 429; i++) res = await read();

  await expectError(res, 429);
  expect(Number(res.headers()["retry-after"])).toBeGreaterThan(0);
});
