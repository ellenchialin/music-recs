import { expect, test, type APIRequestContext } from "@playwright/test";
import postgres from "postgres";
import { blindTestResponse, ratingsResponse } from "../../server/contracts/blind-tests";
import { E2E_DATABASE_URL, RADIOHEAD } from "../e2e/outside-world";
import { expectError, jsonOf } from "./contract";

// The Taste Check's rules as a client meets them: real HTTP against the production build and the
// music_e2e seed, with the real cookie, CSRF and validation code. The service tests
// (server/services/blind-tests.db.test.ts) cover the rules themselves; these check what only the
// route decides: status codes, who the cookie says you are, and that a refused request changes
// nothing in the database.
// Every rating that goes through is 4, 4, 4: the stats are everyone's, and the browser test running
// alongside expects both averages at 4.0

const sql = postgres(E2E_DATABASE_URL, { max: 1, onnotice: () => {} });

test.beforeEach(async () => {
  // Creating and rating share one limit of 12 a minute per address
  await sql`delete from rate_limits where key like 'blindTest:%'`;
});

test.afterAll(async () => {
  await sql.end();
});

const create = async (request: APIRequestContext) =>
  jsonOf(await request.post("/api/blind-tests", { data: { seeds: [RADIOHEAD.mbid] } }), blindTestResponse);
const rate = (request: APIRequestContext, id: string, ratings: unknown, headers?: Record<string, string>) =>
  request.post(`/api/blind-tests/${id}/ratings`, { data: { ratings }, headers });
// What the database holds for a round: its ratings in position order, and whether it counts as rated
async function stored(id: string) {
  const items = await sql<{ rating: number | null }[]>`select rating from blind_test_items where test_id = ${id} order by position`;
  const [round] = await sql<{ rated: boolean }[]>`select rated_at is not null as rated from blind_tests where id = ${id}`;
  return { ratings: items.map((i) => i.rating), rated: round?.rated ?? false };
}
const UNRATED = { ratings: [null, null, null], rated: false };

test("starting a round sets an httpOnly visitor cookie and hides which songs were picked", async ({ request }) => {
  const res = await request.post("/api/blind-tests", { data: { seeds: [RADIOHEAD.mbid] } });

  expect(res.headers()["set-cookie"]).toMatch(/visitor_id=[0-9a-f-]{36};.*HttpOnly/i);
  // The contract is strict: only positions and previews, no artist, title or isRecommended
  const round = await jsonOf(res, blindTestResponse);
  expect(Object.keys(round.songs[0]!).sort()).toEqual(["position", "previewUrl"]);
});

test("a round is rated once: a second rating answers 409 and the first one stays", async ({ request }) => {
  const round = await create(request);
  await jsonOf(await rate(request, round.id, [4, 4, 4]), ratingsResponse);

  await expectError(await rate(request, round.id, [1, 1, 1]), 409);

  expect(await stored(round.id)).toEqual({ ratings: [4, 4, 4], rated: true });
});

// A double click, or a script: the second request must not slip in before the first one commits
test("two ratings sent at once: one goes through, the other answers 409", async ({ request }) => {
  const round = await create(request);

  const statuses = (await Promise.all([rate(request, round.id, [4, 4, 4]), rate(request, round.id, [4, 4, 4])])).map((r) => r.status());

  expect(statuses.sort()).toEqual([200, 409]);
  expect(await stored(round.id)).toEqual({ ratings: [4, 4, 4], rated: true });
});

// 404, not 403: a round someone else started is indistinguishable from one that doesn't exist
test("another visitor's round answers 404 and stays unrated", async ({ playwright, request }) => {
  const round = await create(request);
  const stranger = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  // The stranger needs a cookie of their own: starting a round gives one
  await create(stranger);

  await expectError(await rate(stranger, round.id, [4, 4, 4]), 404);
  await stranger.dispose();

  expect(await stored(round.id)).toEqual(UNRATED);
});

// Two layers refuse this: the route's own cookie check, and the service's update, which matches
// the round's visitor too. Either one alone keeps this green; without both the rating goes through
test("rating without a cookie answers 404 and changes nothing", async ({ playwright, request }) => {
  const round = await create(request);
  const noCookie = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });

  await expectError(await rate(noCookie, round.id, [4, 4, 4]), 404);
  await noCookie.dispose();

  expect(await stored(round.id)).toEqual(UNRATED);
});

test("a round started or rated from another site answers 403 and writes nothing (CSRF)", async ({ request }) => {
  const evil = { origin: "https://evil.example" };
  // A round of our own first, so the cross-site requests carry this visitor's cookie, as a forged
  // form on another site would
  const round = await create(request);
  const [owner] = await sql<{ visitorId: string }[]>`select visitor_id as "visitorId" from blind_tests where id = ${round.id}`;
  const roundsOfVisitor = async () => (await sql`select 1 from blind_tests where visitor_id = ${owner!.visitorId}`).length;

  await expectError(await request.post("/api/blind-tests", { data: { seeds: [RADIOHEAD.mbid] }, headers: evil }), 403);
  await expectError(await rate(request, round.id, [4, 4, 4], evil), 403);

  expect(await roundsOfVisitor()).toBe(1);
  expect(await stored(round.id)).toEqual(UNRATED);
});

test("ratings that aren't three whole numbers from 1 to 5 answer 400 and change nothing", async ({ request }) => {
  const round = await create(request);

  for (const ratings of [[0, 4, 4], [4, 4, 6], [4, 4.5, 4], [4, 4], [4, 4, 4, 4], ["4", 4, 4], null]) {
    await expectError(await rate(request, round.id, ratings), 400);
  }

  expect(await stored(round.id)).toEqual(UNRATED);
});

test("a round ID that isn't a UUID answers 400", async ({ request }) => {
  await create(request);
  await expectError(await rate(request, "not-a-uuid", [4, 4, 4]), 400);
});

test("a round needs one to three valid artist IDs", async ({ request }) => {
  for (const seeds of [[], [RADIOHEAD.mbid, RADIOHEAD.mbid, RADIOHEAD.mbid, RADIOHEAD.mbid], ["radiohead"]]) {
    await expectError(await request.post("/api/blind-tests", { data: { seeds } }), 400);
  }
});
