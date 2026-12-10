import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { suggestionsResponse } from "../../server/contracts/artists";
import { blindTestResponse, ratingsResponse, statsResponse } from "../../server/contracts/blind-tests";
import { describeEvents } from "../../server/contracts/describe";
import { previewEvents, reasonsEvents, recommendationsResponse } from "../../server/contracts/recommendations";
import { E2E_DATABASE_URL, RADIOHEAD } from "../e2e/outside-world";
import { eventsOf, expectError, jsonOf } from "./contract";

// One real request per route, its answer checked against its contract (the collection routes
// have their own file). The E2E build has no Claude key and no way out: the streams that need
// Claude stop with "off", and the MusicBrainz search can only fail

const sql = postgres(E2E_DATABASE_URL, { max: 1, onnotice: () => {} });

test.beforeEach(async () => {
  // All tests come from one address; reset only these routes' counts
  await sql`delete from rate_limits where split_part(key, ':', 1) in
    ('knownSearch', 'search', 'recommendations', 'previews', 'reasons', 'describe', 'blindTest', 'stats')`;
});

test.afterAll(async () => {
  await sql.end();
});

test("the autocomplete finds cached artists by the start of a word", async ({ request }) => {
  const suggestions = await jsonOf(await request.get("/api/artists/known?q=radio"), suggestionsResponse);

  expect(suggestions.map((s) => s.mbid)).toContain(RADIOHEAD.mbid);
});

test("the MusicBrainz search answers 502 when MusicBrainz can't be reached", async ({ request }) => {
  await expectError(await request.get("/api/artists/search?q=radiohead"), 502);
});

test("recommendations, then the previews and reasons of the same list", async ({ request }) => {
  const list = await jsonOf(await request.get(`/api/recommendations?seed=${RADIOHEAD.mbid}`), recommendationsResponse);
  expect(list.recommendations.length).toBeGreaterThan(0);

  const mbids = list.recommendations.slice(0, 2).map((card) => card.mbid!);
  const previews = await eventsOf(await request.get(`/api/previews?${mbids.map((m) => `artist=${m}`).join("&")}`), previewEvents);
  expect(previews.map((e) => e.event)).toEqual(["preview", "preview", "done"]);

  const reasons = await eventsOf(await request.get(`/api/reasons?seed=${RADIOHEAD.mbid}`), reasonsEvents);
  expect(reasons.at(-1)).toEqual({ event: "stopped", data: { why: "off" } });
});

test("the vibe agent stops with off when no model is configured", async ({ request }) => {
  const events = await eventsOf(await request.post("/api/describe", { data: { description: "Dreamy guitar pop" } }), describeEvents);

  expect(events).toEqual([{ event: "stopped", data: { why: "off" } }]);
});

test("a Taste Check round: create, rate, then the stats", async ({ request }) => {
  const round = await jsonOf(await request.post("/api/blind-tests", { data: { seeds: [RADIOHEAD.mbid] } }), blindTestResponse);
  expect(round.songs).toHaveLength(3);

  // All 4s: the stats are everyone's, and the browser test running alongside expects both averages at 4.0
  const revealed = await jsonOf(await request.post(`/api/blind-tests/${round.id}/ratings`, { data: { ratings: [4, 4, 4] } }), ratingsResponse);
  expect(revealed.map((song) => song.rating)).toEqual([4, 4, 4]);

  const stats = await jsonOf(await request.get("/api/stats"), statsResponse);
  expect(stats.versions.length).toBeGreaterThan(0);
});

test("errors carry the documented shape too", async ({ request }) => {
  await expectError(await request.get("/api/recommendations"), 400);
  await expectError(await request.post("/api/blind-tests/00000000-0000-4000-8000-000000000000/ratings", { data: { ratings: [1, 2, 3] } }), 404);
});
