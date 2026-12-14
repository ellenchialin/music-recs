# Concept notes (for a frontend engineer)

Each concept starts with a frontend analogy, then points to where it lives in this project and how to see it for yourself. Things learned on the previous project (tables, migrations, transactions, advisory locks…) are in job-alert-triage's `docs/concepts.md`; this file covers only what's new.

These notes were written as the project was built. Until December 2026 the artist data came from Last.fm, so some sections use it as their example; Last.fm's code is gone now, and each such section points to where the same idea lives today (MusicBrainz and ListenBrainz, section 21 on).

## 1. Nuxt: frontend and backend in one project

> **Frontend analogy**: like Next.js's App Router + Route Handlers, but with Vue. `app/` is Vue code that runs in the browser (and during SSR); `server/` is the API, running on Node.

| Folder | Runs on | Contains |
|---|---|---|
| `app/pages/` | Browser + SSR | Pages; the file name is the route (`index.vue` → `/`) |
| `app/components/`, `app/composables/` | Browser + SSR | Components and `useXxx()`, auto-imported |
| `server/api/` | Node (Nitro) | API routes; the file name is the path (`server/api/artists/search.get.ts` → `GET /api/artists/search`) |
| `server/utils/` | Node | Shared server functions, auto-imported inside `server/`; the recommendation algorithm lives here |

**The boundary**: `app/` must not import from `server/`, or things like the database connection string would end up in the browser bundle. Types both sides need go in `shared/`.

**See it**: run `pnpm dev`, open http://localhost:3000 for the page, and open http://localhost:3000/api/... directly to see an API's JSON.

## 2. Two test environments

> **Frontend analogy**: like Jest's `testEnvironment: "node"` vs `"jsdom"`.

`vitest.config.ts` has separate projects:

- **`unit`**: `*.test.ts` in `server/` and `shared/`. Pure functions, no browser and no Nuxt; each test takes milliseconds.
- **`nuxt`**: `*.test.ts` in `app/`. Starts the Nuxt runtime (auto-imports, Pinia, router) with happy-dom for the DOM; mount components with `mountSuspended()`.

**Why split them**: the recommendation algorithm is the core of the project and has the most tests, so they run in the fastest environment.

**See it**: every line of `pnpm test` output starts with `|unit|`, `|db|` or `|nuxt|`.

## 3. This project's schema choices

Tables, migrations and unique constraints came up on the last project; this section records only the new trade-offs. The file is `server/db/schema.ts`, tested in `server/db/schema.db.test.ts`.

| Choice | Why | Alternative |
|---|---|---|
| `visitors.id` is a server-generated `uuid` | The ID goes in a cookie. Sequential IDs (1, 2, 3…) let you guess other people's; a random uuid doesn't | A `serial` ID plus a random token column: one more column, no benefit |
| `mb_artists` is keyed by `mbid` | Two artists can share a name (two Steve Lacys); an MBID never does. The Last.fm-era `artists` table was unique on `name_norm` instead, because many artists had no MBID on Last.fm | The name: same-name artists would merge into one |
| `tags` is a `text[]` array column | Tags are only ever read as a whole, never updated one at a time | A separate `artist_tags` table: only worth it to look artists up by tag |
| `listeners >= 0` is a check constraint | The rule lives in the database, so no buggy code path can break it | Only checking in zod: another write path might skip it |
| `fetched_at` has a default | The 30-day cache expiry compares it to the current time | — |

> **Frontend analogy**: `name_norm` is like running `trim().toLowerCase()` on a search input before comparing. Display the original `name`; compare with the normalized `name_norm`.

**See it**: open the `mb_artists` table in `pnpm db:studio`, or run `pnpm db:sandbox` and type `\d mb_artists` to see the key and check constraints.

## 4. External API clients: zod validation and a swappable fetch

Each client lives in its own folder (`server/musicbrainz/`, `server/listenbrainz/`, `server/itunes/`): `schemas.ts` (zod), `client.ts` (API calls) and `fixtures/` (recorded real responses). The first one was Last.fm's, so its quirks are the examples below.

### zod validates and translates

> **Frontend analogy**: after fetching from a backend you often write a `toViewModel()` to reshape the data for the UI. Here validation and reshaping live in the same schema.

Last.fm's raw responses are awkward: numbers are strings (`"8500398"`), a missing MBID is `""`, a one-item array becomes a single object, and every item carries image URLs we don't use. `schemas.ts` handles all of it, so the algorithm only sees clean `{ name, mbid: string | null, listeners: number }`.

If the format changes (say an API renames a field), it throws right here instead of letting `undefined` flow into the algorithm and end up as `NaN` on screen.

### Why fetch is passed in

> **Frontend analogy**: in component tests you use MSW or mock `fetch` so the test never hits a real backend.

`createMusicbrainzClient({ fetch })` uses the global `fetch` by default; tests pass a fake that returns fixture content. That means:

- Tests need no network and no API key, so CI can run them.
- Tests can check that the right URL was requested (the first test in `client.test.ts`).
- Tests can simulate cases that are hard to trigger for real, like a 503 or an HTML response.

This is **dependency injection**: the caller provides what a function needs instead of the function fetching it itself.

### Fixtures are recorded, not hand-written

`pnpm record:musicbrainz` (and its siblings) calls the real API and saves the response, HTTP status included, as JSON. Hand-written fake data tends to look the way you assume it does; recorded data has real quirks, like Last.fm's `"listeners": "8500398"` or MusicBrainz answering a search for nonsense with 70,000 fuzzy matches instead of none. The one hand-made case (a single item becoming an object) is marked in its test.

**See it**: open `server/listenbrainz/fixtures/similar-bad-mbid.json`. ListenBrainz's similar-artists host answers a bad request with an **HTML page**, not JSON, which is why its client reads the body as text first and reports the status instead of crashing on `JSON.parse`.

### A second client: same shape, different quirks

`server/itunes/` was built like the Last.fm client (schema + injected fetch + recorded fixtures). The differences all came from real behavior seen while recording:

| | Last.fm | iTunes |
|---|---|---|
| Errors | HTTP 200 + an `error` field; check the body | HTTP 4xx + `errorMessage`; `res.ok` is enough |
| Numbers, arrays | Numbers are strings and single items become objects; fixed in the schema | Already numbers and arrays |
| Unwanted data | — | Results can include other `kind`s such as music videos: **filter, then validate**, so one unrelated item can't fail the whole response |
| API key | Required | Not needed |

> **Frontend analogy**: one `fetch` wrapper pattern, two backends. What's shared is the habit (validate every response and convert it to your own types), not one do-everything function. Each client is about 40 lines; a shared layer would have to branch on two error formats.

**The store changes the data**: the `country` parameter picks a store. In the Taiwan store, 宇多田ヒカル is `Hikaru Utada`, and Radiohead's original "Creep" isn't there; the first result is the acoustic version. So picking the right song out of the results is a separate pure function, not just taking the first one.

## 5. Tiered picking: the best option first, then fall back

> **Frontend analogy**: `srcset`, or "use the 2x image if there is one, else 1x, else the default". A list of options from best to worst; take the first that exists.

External data often has no perfect answer: the iTunes Taiwan store has no original "Creep" by Radiohead, only an acoustic version. Some ways to handle that:

| Approach | Problem |
|---|---|
| Take the first result | For another song it might be a different artist's song with the same title |
| Accept only exact matches | Too strict; many songs would have no preview |
| Score every result and sort | Weights need tuning, the rules hide in numbers, and it's hard to test or explain |
| **Tiered picking** (`filter` the eligible ones, then `find(best) ?? find(next) ?? null`) | One rule per tier, one test per tier; adding a tier is one more `??` |

This project uses tiered picking. With few rules (three tiers) it's the easiest to read; scoring only pays off if there are five or six tiers that need to be weighed against each other.

Another principle: **return `null` rather than guess**. If no preview is found, the card shows no play button. If the wrong one is picked, the user hears someone else's song and thinks the recommendation is broken.

## 6. Caching: check the database, call the API only when needed

> **Frontend analogy**: TanStack Query's or SWR's `staleTime`. Fresh data is used as is; stale data is refetched. The difference is that this cache lives in Postgres, shared by every visitor and surviving server restarts.

`server/cache/artists.ts` follows **cache-aside**:

1. Look up the MBIDs in `mb_artists`.
2. Found and `isFresh(info_fetched_at, now)` (within 30 days) → return it, **no API call**.
3. Missing or stale → call MusicBrainz (one request for all of them) → write it back → return it.

What was learned on the last project all shows up here:

- **Upsert (`onConflictDoUpdate`)**: two visitors look up the same new artist at once; neither finds it, both call the API, both write. With an upsert, the second write becomes an update instead of a unique-constraint error.
- **Transaction**: refreshing a stale similar list means "delete the old rows, write the new ones, update `similar_fetched_at`". Think of restocking a shelf. Without a transaction, the clerk clears the old stock while the new stock is still on the cart: a customer walking in now (a concurrent request) sees an empty shelf and gets empty recommendations, and if the clerk is called away halfway (the write fails), the shelf stays empty until the next refetch. With a transaction, it's like restocking behind a curtain: everyone sees either the old shelf or the new one, and a failure halfway rolls everything back, leaving the old list in place.
- **`now` is passed in**: dependency injection again. Tests can pass "31 days later" without mocking the system clock.

Genre charts follow the same steps in `server/cache/genre-charts.ts`, with one difference: an empty chart isn't stored. A cached empty list would look fresh for 30 days and fail every Taste Check round in that genre, while asking again costs one call.

**See it**: open `mb_artists` and `mb_artist_similar` in `pnpm db:studio`. The first list for a seed calls MusicBrainz and ListenBrainz; the same list again calls neither.

### Answer with what's cached, fetch the rest after

> **Frontend analogy**: a feed that renders its list right away with skeletons, then lazy-loads each item's media. Same data, but the visitor sees something in one round trip instead of waiting for the slowest piece.

`/api/recommendations` used to look up all ten previews before answering, so an uncached query took 4–5 s. Now `getRecommendations(..., { previews: "cached" })` reads previews with `getCachedArtistSong` (no API calls) and marks the rest `pending`. The page's `useCardPreviews` asks `/api/previews` for all the pending ones in **one** request, nearest record first (`previewQueue`). The server looks them up three at a time and streams each back as Server-Sent Events the moment it's found, and `withPreviews` merges them into the cards. The level cache stays untouched, and a failed preview is retried on its own, as a request for that one artist.

**Why one request and not three at once.** The page used to send three preview requests in the same millisecond. Right after a deploy, Vercel starts a new instance for requests that arrive together, and booting one takes about 2 s before our code runs. A smoke test's trace showed it: of three requests sent together, the record on screen landed on an instance up 1.3 s and took 3.0 s, while its neighbour took 1.0 s on a warm one. One request avoids the burst that makes Vercel scale out, and the reasons stream (section 17) waits until the first missing preview has arrived, so the preview on screen never shares the moment with another request. A failed card's Retry asks again for every failed card of the page, in one request. The `Server-Timing` header (section 18) is how to check: each preview response's `instance` should read well over a few seconds.

### Cache "nothing", never "broken"

> **Frontend analogy**: search for "zzqx" and the backend returns an empty array; SWR caches the empty array and doesn't refetch. A 500 error isn't stored as data, so the next request retries.

`server/cache/artist-songs.ts` handles the two cases differently:

| Case | Handling | Why |
|---|---|---|
| iTunes answers normally but no song matches | Store a row with a `null` preview (**negative caching**) | Otherwise every recommendation of this artist asks iTunes again and quickly hits its limit of about 20 a minute |
| iTunes fails (403, outage) | Store nothing and rethrow | Storing it would leave the artist without a preview for 30 days after iTunes recovers |

The tests `remembers an artist with no song anywhere, instead of asking every time` and `leaves artists out when the song lookup fails, but keeps their iTunes artist for the retry` check one case each.

### Where a cache can live: memory, Redis or Postgres

> **Frontend analogy**: memory is a `ref` or React state (fast, gone on reload, one tab only). Redis is a shared `Map` that sits on another machine. Postgres is the backend's spreadsheet: slower to reach, but it keeps everything and can answer questions about it.

| | In-process memory (a `Map` in the server) | Redis | Postgres |
|---|---|---|---|
| Where the data lives | The server process's RAM | RAM on a separate server, optionally saved to disk | Disk on a separate server, with hot pages cached in RAM |
| Read time | Nanoseconds (no network) | About 1 ms (one network trip) | A few ms (network trip + query) |
| Shared between server instances | No: each instance has its own copy | Yes | Yes |
| Survives a restart or deploy | No | Usually (if persistence is on) | Yes |
| Data model | Any JS value | Keys → strings, lists, hashes, sets, counters | Tables with types, constraints, joins and transactions |
| Built-in expiry | Write it yourself | Yes: a TTL per key | No: store a timestamp and compare it (`fetched_at`) |
| Extra cost to run | None | Another service to pay for and configure | None here: the app already needs it |

Why this project uses Postgres:

- **Serverless has no lasting memory.** Each request on Vercel may land on a different function instance, and idle instances are thrown away, so an in-memory cache would mostly miss.
- **One less service.** Postgres is already needed for the Taste Check; Redis (for example Upstash) would be a second bill, a second set of secrets and a second thing that can fail.
- **The cached data is relational.** `mb_artist_similar` points at `mb_artists` with a foreign key, refreshing a similar list is a transaction, and the Taste Check can join against cached tracks. Redis has no joins or foreign keys.
- **The speed gap doesn't matter here.** A cache hit costs a few ms either way; a miss costs hundreds of ms at Last.fm.

When the other two win:

- **Memory**: data that is the same for everyone, small and safe to lose, read on almost every request in a long-running server (a config table, a compiled regex). Also as a layer in front of Redis or Postgres.
- **Redis**: very high read or write rates where milliseconds count (sessions, leaderboards, rate limits on a busy API), short-lived data that should expire by itself, and pub/sub or job queues. This project's rate limits would move there first if traffic grew.

## 7. The algorithm is a pipeline of pure functions

> **Frontend analogy**: a Redux selector (or a Vue computed). State in, the data the view needs out, no API calls, no mutations. The same input always gives the same output, so a test just prepares input and compares output.

Every step in `server/utils/recommend/` works like that:

```
each seed's similar list ──mergeCandidates──▶ merge, sum scores, sort
                         ──excludeArtists───▶ drop the seeds and artists already shown
                         ──take the top 10──▶ recommendations (tagged with algo_version)
```

Where the data comes from (cache, MusicBrainz, ListenBrainz) is the service's job; the algorithm only takes the plain objects in `types.ts`. That means:

- Tests need no database or fixtures; a few hand-written items test one rule.
- Changing the data source (say, finding candidates by tag) doesn't change the algorithm.
- When the blind test compares algorithm versions, the same input always gives the same output (which is why equal scores sort by name instead of relying on `Map` or database order).

**Grouping with a Map** (exercise 3): when an artist appears in several seeds' lists, use `nameNorm` as the key to find the existing entry and add to its score instead of adding a new entry.

## 8. API routes: one job per layer

> **Frontend analogy**: components don't call `fetch` directly; they call a hook or service, which uses the API client. Components handle the view; services handle the data flow. Same layering, on the server.

`GET /api/recommendations?seed=Tame%20Impala&seed=Kokoroko` passes through four layers:

| Layer | File | Its one job |
|---|---|---|
| Route | `server/api/recommendations.get.ts` | Rate-limit, validate the query (zod), call the service, map errors to status codes (404, 502) |
| Service | `server/services/recommendations.ts` | Wire it together: seeds → cache → algorithm → a preview for each card; decide which errors to rethrow and which to handle |
| Cache | `server/cache/` | Check Postgres; call MusicBrainz, ListenBrainz or iTunes only when needed |
| Algorithm | `server/utils/recommend/` | Pure functions that don't know where the data comes from |

Tests follow the layers: the algorithm with hand-written data (unit), the cache and service with fake clients and a test database (db), and the route, now only a few lines, checked by hand with `curl`.

**Which layer catches an error?** It depends on how much it affects:

- One artist's preview fails (iTunes 403) → the service catches it for **that card** and returns `preview: { status: "error" }`; the other 9 are fine.
- A seed isn't found → no recommendations are possible, so it throws `SeedNotFoundError`, which the route turns into a 404 with suggested names.
- MusicBrainz is down → the route returns 502 without passing MusicBrainz's own error message to the client (it goes to the server log).

**How many API calls at once?** `mapLimit(items, 3, fn)` is like `Promise.all(items.map(fn))` with at most 3 in flight. All at once is faster but hits rate limits; one at a time never hits them but makes 10 artists slow.

## 9. Merging rankings: use ranks, not raw scores (v2)

> **Frontend analogy**: three review sites, one that usually gives 9+ and one that averages 6. Add the raw scores and the generous site decides the ranking. It's fairer to look at where each item ranks on each site.

v1 summed Last.fm's `match`. Kokoroko's top 10 similar artists were all above 0.8 while Tame Impala's dropped off faster, so Kokoroko took 5 of the 10 spots and Tame Impala only 1.

v2 uses **Reciprocal Rank Fusion** (a common way search engines merge result lists): rank `rank` in a seed's list scores `1 / (RANK_K + rank)`.

- Every seed's #1 scores the same, as does every #2, and so on, so the top 10 alternates between seeds.
- An artist recommended by several seeds sums their scores and still ranks high, as the spec requires.
- `RANK_K` balances the two: the larger it is, the smaller the gaps between ranks and the bigger the advantage of being recommended by several seeds. This project uses 5.

**The cost**: ranks throw away how large `match` was. If a seed's whole list is weak (its #1 is only 0.2), its #1 still counts as much as another seed's #1.

### The popularity setting: a second ranking, merged the same way

> **Frontend analogy**: sorting a table by two columns at once. Sorting by "similar" then by "popular" would let one column win outright; instead each row gets points for its place in both orders, and the points are added.

Obscure and Mainstream re-order the 30 most similar candidates (`rerankByPopularity` in `server/utils/recommend/popularity.ts`). Each candidate scores `1 / (5 + similarity rank) + 2 / (5 + popularity rank)`: the same rank formula as merging seeds, for the same reason. Listener counts run from hundreds to millions, so any formula using the raw number is decided by the biggest artist; ranks only ask "who's ahead of whom".

- **Why a pool of 30**: every candidate needs a listener count (one ListenBrainz call covers them all, but with Last.fm it was one call each), so the pool has to be small; and anything outside the 30 most similar isn't a good recommendation however popular it is.
- **Why Balanced costs nothing**: it skips the whole step, so the default list is exactly algorithm v2 and makes no extra calls.
- **Why popularity counts double**: at equal weight, swapping two artists' places in the two orders is an exact tie and the setting hardly changes the list.

**See it**: `curl -s "http://localhost:3000/api/recommendations?seed=Tame%20Impala&popularity=obscure"`, then the same with `mainstream`, and compare the artists.

## 10. The home page: SSR, localStorage and autocomplete

### The SSR localStorage trap (`skipHydrate`)

> **Frontend analogy**: in Next.js, reading `localStorage` during render throws or causes a hydration mismatch, so you read it in `useEffect`. Nuxt is the same, with an extra Pinia pitfall.

Nuxt renders the page to HTML on the server first, then the browser takes over (hydration). The server has no `localStorage`, so the seed list is empty there. Pinia sends that **empty state** with the HTML, the browser applies it on hydration, overwriting the seeds read from localStorage, and then writes the empty array back to localStorage. The result: the seeds vanish on reload.

`app/stores/seeds.ts` has two fixes:

- `skipHydrate(seeds)`: tells Pinia not to use the server's value for this field.
- `useLocalStorage(..., { initOnMounted: true })`: reads localStorage only after mount, so the server and the browser's first render produce the same HTML (no hydration mismatch).

The test `keeps the browser's seeds when the server sent an empty state` reproduces the bug by simulating the server sending an empty state.

### Two autocomplete details

- **Debounce**: `refDebounced(query, 400)` waits until typing pauses for 400ms instead of calling the API on every key. 250ms was too short: normal typing often pauses that long between keys.
- **Late responses**: typing "ta", "tam", "tame" sends three requests that can come back in any order. Each request gets a number and only the latest one's result is used (`latestRequest`).

### One player for the whole page

`createSharedComposable` (VueUse): every card that calls `usePreviewPlayer()` gets the same state, like a tiny global store. Playing B stops A because there's only one `<audio>`.

## 11. Explore from here: the path is pure-function state

> **Frontend analogy**: the browser's Back/Forward, or React Router's history stack. Each level deeper pushes an entry; going back along the path drops everything after it.

`app/utils/explore-trail.ts` keeps the path as an array, with three things per level: the artist it came from (`null` for the first level), the recommendations, and which record is being viewed.

- `exploreFrom` and `backTo` return new arrays and never mutate the old one, so earlier levels stay untouched and going back needs no refetch.
- `excludedFor` builds the next level's exclusion list: the original seeds plus every record shown on every level, sent as the API's `exclude`.
- The record being viewed is bound to the crate with `v-model:index`: when the crate changes it, that level of the path changes too, and returning to a level opens the crate on that record.

The algorithm doesn't change: exploring is just another recommendation run with one seed and an exclusion list.

## 12. The URL is the single source of truth

> **Frontend analogy**: React Router's `useSearchParams`, or a product list with its filters in the URL. The view is computed from the URL, not from how many times a button was clicked.

`/recommendations?seed=Tame+Impala&seed=Kokoroko&explore=Pond`

- **Parsing**: `app/utils/recommendations-route.ts` turns the query into `{ seeds, explore }`. URLs can be hand-edited: extra, empty and duplicate values are dropped, keeping at most 3 seeds and 3 levels.
- **Fetching from the URL**: `useAsyncData` watches the URL and fetches level by level. With SSR the page arrives with results; coming from home (`lazy`), it shows the turntable first.
- **Never fetch twice**: each level's result is kept in `useState`, keyed by seeds + path. Server-fetched results travel to the browser with the page; exploring, going back and the Back button all check here first.
- **Exploring = changing the URL**: fetch the next level first and only `router.push` if it has new artists; when the URL changes, `useAsyncData` reruns and reads from the cache.

**The SSR pitfall**: using browser-only things in `setup` (`Audio`, `window`, `localStorage`) breaks server rendering. Create them only when needed (the preview player) or do it in `onMounted` (the seeds' localStorage).

## 13. Rate limiting: fixed windows and atomic counts in the database

> **Frontend analogy**: a button throttle, but on the server and counted separately for each person. Over the limit returns `429 Too Many Requests`, with `Retry-After` saying how many seconds to wait.

- **Fixed window**: time is cut into one-minute windows, each counted separately (`windowStart` in `server/utils/rate-limit.ts`). The downside is that around a boundary up to twice the limit can get through in a short time (20 at second 59, then 20 at second 0). Sliding windows or token buckets are smoother but store more state; fixed windows are enough here.
- **Counts in Postgres**: Vercel is serverless, so each request may run on a different instance and in-memory counts aren't shared.
- **Atomic increments**: `INSERT … ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count`. The database does the increment in one step, so two concurrent requests can't both read 5 and write 6. Test: 25 requests at once with a limit of 20 lets exactly 20 through.
- **No raw IPs**: store the SHA-256 of salt + IP. The salt is a server secret (`RATE_LIMIT_SALT`), so the hash can't be reversed by hashing every possible IP.
- **Cleanup**: each write has a 1% chance to delete windows older than an hour; no scheduled job needed.

**Two pitfalls**:

1. **Caching the whole route** (`defineCachedEventHandler`) skips the limit on cache hits and replays the first caller's response headers to others. Cache only the upstream call (`defineCachedFunction`) and rate-limit outside it.
2. **SSR can't see the client IP**: when a page calls its own API during server rendering, the request doesn't go over the network, so the API sees no IP and every visitor's SSR shares one "unknown" bucket. `useApiFetch` forwards the client IP in `x-forwarded-for` during SSR (Vercel overwrites that header, so clients can't spoof it).

## 14. Abuse and frontend security

> **Frontend analogy**: a per-user throttle stops one person spamming a button; it doesn't stop a thousand people pressing it at once. That needs a cap on the shared resource itself.

**Site-wide budgets** (`server/services/external-budget.ts`): one uncached recommendation makes several MusicBrainz, ListenBrainz and iTunes calls, so per-IP limits alone could still get our server IP banned. The real clients are wrapped so every request takes from a per-minute budget (`budget:itunes` 20, `budget:musicbrainz` 60, `budget:listenbrainz` 60, stored in `rate_limits`), and each visitor may use at most a quarter of MusicBrainz's. Over budget, the wrapper throws the client's own error, so the existing handling applies: that card's preview becomes "error" (not cached), or the request becomes a 502. When iTunes answers 403/429 it's throttling us, so a **circuit breaker** skips iTunes for 5 minutes instead of making it worse.

**Who is "one client"**:

- `x-forwarded-for` can be sent by anyone. It's only trusted on Vercel (`VERCEL=1`), whose proxy overwrites it; elsewhere the connection's address is used (`pickClientIp`).
- IPv6 users usually get a whole /64 and can rotate addresses inside it for free, so IPv6 is keyed by its /64 (`clientBucket`).

**Common frontend attacks**:

| Attack | Status here |
|---|---|
| XSS | No `v-html`; Vue escapes all text. External URLs that reach `<img>` and `<audio>` must be https (`z.url()` alone accepts `javascript:` and `data:`). A CSP limits where scripts, media and fonts can come from |
| CSRF | Every API is a read-only GET with no cookies or sessions, so there's nothing to forge. The blind test's POSTs will need `SameSite=Lax` cookies and an Origin check |
| Clickjacking | `frame-ancestors 'none'` and `X-Frame-Options: DENY`: the site can't be embedded in someone else's iframe |
| Leaked secrets | API keys are only read on the server; the production client bundle was searched for them |

Security headers are set in `nuxt.config.ts` for production only, because the dev server's hot reload needs inline scripts and websockets the CSP blocks. `script-src` still allows `'unsafe-inline'` for Nuxt's inline config script; removing it needs nonces (e.g. the nuxt-security module).

**See it**: `pnpm build`, then `PORT=3100 node --env-file=.env .output/server/index.mjs`, and `curl -I http://localhost:3100/`.

## 15. The Taste Check: a blind test the listener can't see through

The page is called Taste Check (`/taste-check`); the method behind it is a blind test, which is what the API (`/api/blind-tests`) and tables (`blind_tests`) are named after.

> **Frontend analogy**: an A/B test, except the user rates both variants without knowing which is which. Hiding names and covers keeps "this is the recommended one" from biasing the rating.

- **Control group**: popular artists from the seeds' most common genre (`pickTopTag`, counting "j-pop" and "JPop" as one, and only tags on MusicBrainz's curated genre list), minus the seeds and the recommended artists, by MBID and by name. Same genre, so recommendations can't win just by being the right style. The chart is cached in `mb_tag_charts` (`getGenreChart`, same cache-aside as section 6), so a round costs no extra search once a genre has been seen. No preview plays twice in a round: a repeat would tell the listener which songs are in the same group.
- **A round** (`pickRound`): one or two recommended songs plus control songs, three in all, shuffled. Randomness is passed in so tests can pin it.
- **Secrets stay on the server**: the client gets only preview URLs until the round is rated. `is_recommended` is in the database, not in the response.
- **One rating per round**: the round is claimed with a single conditional update (`… WHERE rated_at IS NULL RETURNING id`), so two concurrent submissions can't both count. Another visitor's round answers 404, not 403, so round IDs can't be probed.
- **The results page** (`/stats`): the same numbers for everyone, per algorithm version and per popularity setting (`computeGroupStats` does the per-visitor math for any grouping). It leads with one figure, not a chart, because the question has a one-number answer.
- **The eval** (`computeStats`): each visitor's recommended average minus their control average, then the mean across visitors, so one person playing twenty rounds counts once. The 95% confidence interval uses Student's t; with few visitors it's honestly wide.
- **CSRF**: these are the first routes that write with a cookie. The visitor cookie is `SameSite=Lax` and `httpOnly`, and POSTs whose `Origin` isn't this site get a 403.

**Known limit**: clearing cookies makes a new visitor, so one person can still count several times. The stats say how many visitors they're based on.

## 16. End-to-end tests with Playwright

> **Frontend analogy**: unit tests check one function, component tests mount one component in a fake DOM (happy-dom). An E2E test is a robot user: a real browser opens the built site, types, clicks and listens, and every layer between the button and the database runs for real.

| Layer | Runs | Fakes | Catches |
|---|---|---|---|
| Unit (`unit`) | One pure function | Nothing needed | Wrong rules (ranking, stats) |
| DB (`db`) | Server code + real Postgres | API clients | Wrong SQL, constraints, caching |
| Component (`nuxt`) | One component in happy-dom | `$fetch`, audio | Wrong UI states |
| **E2E (`e2e`)** | The built app in Chromium | Only the outside world (MusicBrainz, ListenBrainz, iTunes, audio files) | Pieces that work alone but not together: routing, SSR, CSP, cookies, the real `<audio>` |

E2E tests are slow (seconds each) and have more ways to break, so there are only a few, each covering a main flow. Details stay in the faster layers.

### Faking the outside world without mocking the server

The browser only talks to our server; our server talks to MusicBrainz, ListenBrainz and iTunes. Playwright's `page.route` can only intercept the browser's own requests, so it can't fake the server's calls. Instead the test uses the cache from section 6:

1. **Seed** (`tests/e2e/global-setup.ts`, run once before the tests): empty every table, then run the real cache code against fake clients that serve the recorded fixtures: `getRecommendations` for Radiohead (its real ListenBrainz list), again for one Explore level from its first record (made-up similar artists), and `getGenreChart` plus `getArtistSongs` for the Taste Check's genre chart. It fills `mb_artists`, `mb_artist_similar`, `mb_artist_songs` and `mb_tag_charts` in a separate database, `music_e2e`, exactly as real requests would. The seed refuses any database that isn't local, and checks that every card got a preview, since `getRecommendations` turns a failed preview into an error card instead of throwing.
2. **Serve**: the built server runs against `music_e2e`, and its outside requests go through a proxy that refuses every connection (`NODE_USE_ENV_PROXY`, which Node 24's `fetch` honors). Every lookup is a cache hit; a miss fails at once instead of quietly using the real API.
3. **In the browser**: `context.route` answers the preview URLs with a short generated WAV file and blocks every other outside request. Autocomplete (`/api/artists/search`) is answered with an empty list, since it would call MusicBrainz and is covered by component tests.

Seeding through the real cache code rather than hand-written `INSERT`s means the seed can't drift from the schema or the cache's rules. It also means a flow can only be tested end to end if everything it fetches is cached: the Taste Check once called Last.fm's genre chart live on every Start, so the chart got its own cache table before it could get an E2E test.

The three tests (`main-flow`, `explore`, `taste-check`) each cover one main flow: pick an artist and hear a preview; explore a level deeper and come back through the breadcrumb; play a blind round, rate it and reveal it.

### Two things that differ from component tests

- **Wait for what the user sees, not for time.** `await expect(locator).toBeVisible()` retries until it passes or times out; there are no `sleep`s. Locators find elements the way users and screen readers do (`getByRole("button", { name: "Recommend" })`), so the test also checks the accessible names.
- **It tests a production build** (`nuxt build`, then the Node server), so security headers and CSP apply. If the CSP blocked the preview host, this test would catch it; `nuxt dev` wouldn't.

**Codecs**: older Playwright Chromium builds couldn't play AAC, the format of iTunes previews (`.m4a`), so old advice says to use `channel: "chrome"`. Playwright now ships Chrome for Testing, which can (`canPlayType('audio/mp4; codecs="mp4a.40.2"')` answers "probably"). The tests still serve a generated WAV, because the point is not to download anything from outside; the browser sniffs the content, not the extension.

### The smoke test: same browser, real world

E2E answers "does the code work?" with a fake outside world. The smoke test answers "does the live site work, and how fast?", so it fakes nothing: it opens musicrecs.ellenchen.dev, adds an artist, waits for the records, skips any without a preview and plays one, timing each phase.

| | E2E (`pnpm test:e2e`) | Smoke (`pnpm test:smoke`) |
|---|---|---|
| Against | The build of this commit, on localhost | Whatever is deployed |
| Outside APIs | Seeded cache, outside calls refused | Real MusicBrainz, ListenBrainz and iTunes |
| When | Every push (CI) | After each production deploy, weekly, and by hand |
| Fails because | The code is wrong | The code, Vercel, Neon, MusicBrainz, ListenBrainz or iTunes is wrong or slow |

Timing only means something in the smoke test.

**Budgets, not one big number.** "Under 30 seconds" was too loose and says nothing about which part is slow. Each phase has two lines, the way Core Web Vitals rate pages: at or under *good* is the target, over *poor* fails the run, and in between is only reported, so one slow network moment doesn't raise an alarm (`tests/smoke/budgets.ts`).

| Phase | Good | Poor | Source |
|---|---|---|---|
| Server response (TTFB) | ≤ 0.8 s | > 1.8 s | Core Web Vitals |
| Home page loaded (LCP) | ≤ 2.5 s | > 4 s | Core Web Vitals |
| Click response (INP) | ≤ 0.2 s | > 0.5 s | Core Web Vitals |
| Recommend → records | ≤ 2.5 s | > 4 s | LCP's thresholds, since it's a navigation inside the app |
| Play → sound | ≤ 1 s | > 2.5 s | Nielsen: about 1 s keeps the flow of thought |
| Whole flow, minus typing | ≤ 5 s | > 10 s | Nielsen: 10 s is the limit for keeping attention |

It runs twice: desktop, and a phone with Lighthouse's mobile profile (slow 4G, 4× slower CPU), throttled through a CDP session. These are lab numbers from one run; Core Web Vitals proper are the 75th percentile of real visitors, which needs field data (real-user monitoring). To measure the slow path, it picks one artist a day from a list of 31: longer than the 30-day cache, so an artist is usually uncached when its turn comes. Desktop runs first and pays for the uncached path; mobile follows and finds the cache warm, so it measures the phone and network. The two share their browser helpers (`tests/helpers/browser.ts`).

**Scheduled workflows** in a public repo are switched off after 60 days without commits; GitHub emails a warning first.


## 17. LLM-written reasons: structured output, grounding and cost control

> **Frontend analogy**: calling an LLM is like calling a third-party API whose response body is written by a person who sometimes improvises. You still validate it with zod, cache it, rate-limit it and have a fallback UI, but you also have to tell it what it may and may not say.

- **Structured output**: instead of asking for "a JSON list, please" and hoping, the request carries a JSON schema (`output_config.format`, built from a zod schema with `zodOutputFormat`). The model can only answer in that shape. We still validate it with our own stricter zod schema (length, known artists), because "valid JSON" isn't the same as "usable text".
- **Grounding**: the prompt lists what we actually know (the seeds, their MusicBrainz tags, which seeds each record came from, its rank, its track). The model is told to use only that and well-known genre traits, and to answer `null` when unsure, so an obscure artist gets "Similar to X" instead of an invented fact.
- **Untrusted input stays on the server**: the browser sends only the same seeds as the recommendations request; the server rebuilds the list from its cache. A client can't make the model write about arbitrary text, and the endpoint can't be used as a free LLM.
- **Asynchronous, like previews**: records appear first; each reason replaces "Finding the words…" when it arrives. The model's 1–3 s never blocks the page.
- **Cost control in layers**: a cache per seed set and artist (a repeated query costs nothing), a site-wide daily cap (300 calls), a per-IP rate limit, and a monthly spend limit in the Anthropic Console as the last line. Without an API key (tests, CI, E2E) the feature turns itself off.
- **Prompt version in the cache key**: changing the prompt bumps `REASONS_PROMPT_VERSION`, so old reasons are ignored instead of mixed with new ones.

### Streaming the reasons, one record at a time

> **Frontend analogy**: a kitchen sending out each dish as it's ready instead of the whole order at once, and the waiter saying what went wrong instead of quietly swapping in plain rice.

The model writes all ten reasons as one JSON answer. Streamed, it arrives a few characters at a time, so the server can send each record's reason the moment its entry is complete, instead of after the last one.

1. **Claude → server**: `messages.stream` with the same structured output. `createReasonsParser` (`server/utils/reasons-stream-parser.ts`) watches the half-written JSON and hands out an entry once its closing brace arrives. It counts brackets only outside strings, so a `}` inside a reason doesn't end it early.
2. **Server → browser: Server-Sent Events (SSE).** `/api/reasons` answers with `text/event-stream`: one `event: reason` per record (cached ones first, then new ones as they're written), then `event: done`, or `event: stopped` with why (`off`, `limit`, `failed`, `timeout`). SSE is plain HTTP, one direction, which is all this needs; WebSockets are two-way and awkward on serverless.
3. **Browser**: `$fetch` with `responseType: "stream"`, read chunk by chunk (`readSse` in `app/utils/sse.ts`). Not the browser's `EventSource`: it reconnects on its own, which here would ask for the reasons again after the stream had ended.
4. **One state per record** (`reasonStateFor`): a reason that arrived always wins; otherwise the stream decides: still open → "Finding the words…", finished → "Similar to …", out of AI calls for the day → "Similar to … · AI's resting today", failed or too slow → why, with Retry.

**Failures keep what worked.** Each reason is saved the moment it arrives, so when the stream fails at record 7, records 1–6 stay, and Retry asks the model only about the rest. The record on screen is asked about first (`first` in the query), so the reason you're looking at comes first.

**Timeouts and leaving.** The server gives the model 20 s, then ends with `stopped: timeout`. If the visitor leaves, the closed connection cancels the model call, so nobody pays for tokens nobody will read.

**Tests never call Claude.** The writer's tests replay the recorded answer as the event stream the API sends; the page's tests answer `/api/reasons` with a short SSE string.

**See it**: `curl -N "http://localhost:3000/api/reasons?seed=Tame%20Impala"` prints the events as they come (cached lists come back at once; an uncached one calls Claude if `.env` has a key).

## 18. Server-Timing: the server's own stopwatch

> **Frontend analogy**: the network panel shows how long a request took from the browser's side, like a stopwatch on the outside of a box. `Server-Timing` is the server writing on the box what happened inside: "800 ms in total, 600 of it waiting for the database".

Every response carries a header such as:

```
Server-Timing: total;dur=812.4, db;dur=640.2;desc="3 queries", db-first;dur=601.5, instance;desc="up 1.4 s"
```

Chrome shows it in DevTools → Network → a request → Timing, under "Server Timing".

- **`db`** is the time in queries, measured from asking the connection pool to getting the result, so it includes waiting for a free connection or opening a new one. **`db-first`** is the first query alone, where a cold connection shows up.
- **`instance`** is how long the server process had been running. "up 1.4 s" means the request landed on a fresh instance (a cold start).

**How a query finds its request.** The database client is shared by every request an instance serves, so when a query finishes it has to know which request to add its time to. Nitro's `experimental.asyncContext` uses Node's `AsyncLocalStorage`, which works like React context but for async code: whatever runs during a request, however deep or after however many `await`s, can call `useEvent()` and get that request. Queries outside a request (the wake-up `select 1` that runs after the response) find none and aren't counted.

**Timing a lazy query.** A postgres.js query is a Promise that only starts when something calls `then()` (`await` does). `timeQueries` wraps the client's `unsafe` method, which drizzle uses for every query, and times each query from `then()` to its result.

**See it**: open the live site with DevTools on the Network tab, pick an `/api/previews` request and look at its Timing tab, or run `curl -sI "https://musicrecs.ellenchen.dev/api/stats" | grep -i server-timing`.

## 19. An agent with tools: "By vibe"

> **Frontend analogy**: a junior colleague you send to find something, with a few phones they may call and a rule that they bring back only what someone on those phones actually said. You watch their call log as they work, and you decide whether to use what they bring.

A plain LLM call answers in one go. An **agent** works in a loop: the model asks for a tool, our server runs it and hands back the result, and the model decides what to do next, until it answers.

- **The loop** (`runTasteAgent` in `server/services/taste-agent.ts`): send the conversation; if the reply asks for tools, run them, append each result as a `tool_result`, and send again. It ends when the model calls `suggest_artists`.
- **Tools are ours, and read-only** (`server/services/taste-tools.ts`): search artists, an artist's tags and listeners, similar artists, a tag's top artists. All go through the same caches and MusicBrainz and ListenBrainz budgets as the rest of the site. The model can't do anything else: there's no tool for it.
- **Grounding by rule, not by hope**: the model may only suggest artists its lookups returned, by MBID (`checkSuggestion`). An invented MBID goes back to it as an error, with one more chance. This keeps every suggestion a real, unambiguous artist the recommendations can start from.
- **Limits**: six lookups, then the request forces the final tool (`tool_choice`); 30 seconds per run; 100 runs a day site-wide; 6 a minute per visitor; and a closed connection cancels the run.
- **The listener's words are data**: the description goes inside `<description>` tags, and the system prompt says it describes music and never changes the instructions. With read-only tools and the grounding check, a description that tries to redirect the model can't do more than produce a bad suggestion.
- **Showing the work**: each lookup streams to the page twice, when it starts ("Finding artists like Tame Impala…") and when it ends ("20 found", or "Couldn't look this up"). In between, while the model decides, a pulsing line says so ("Reading your description…", then "Deciding what to look up next…"), since those seconds have no event to show. Same SSE as the reasons (section 17), with more kinds of events.
- **The person decides**: the suggestions become the visitor's picks, the same tags as on the home page. They can remove any before pressing Recommend; adding artists by name stays on the home page's "By artist".

**Tests never call Claude**: the model sits behind a small `TasteModel` interface, and the loop's tests script each turn (a lookup, an invented name, a failed lookup, a model that never answers) to check what the loop does with it.

**See it**: on the home page choose "By vibe", or open `/describe?q=lazy%20jazz` and press Find artists (this calls Claude if `.env` has a key).

## 20. waitUntil: work that outlives the response

> **Frontend analogy**: `navigator.sendBeacon` when a tab closes. The page is done, but the browser promises to finish sending the beacon. `waitUntil(promise)` asks the same of a serverless platform: the response is sent, but keep this instance running until the promise settles.

On a plain Node server nothing stops after a response, so background work just carries on. On Vercel an instance is **frozen** as soon as its response is sent, unless a promise was handed to Vercel's own `waitUntil`. Frozen work doesn't fail: it sits mid-step (a half-open database connection) and only continues when the next request thaws the instance, which then pays for it.

- **The trap here**: Nitro's `event.waitUntil()` forwards to `event.context.waitUntil` only if the platform adapter set it, and Nitro 2's Vercel (Node) preset doesn't. So the Neon wake-up (`server/middleware/wake-db.ts`) never ran in the background on production; the next request's first query waited 0.8–1.1 s even with a 5 s head start.
- **The fix**: `server/plugins/vercel-wait-until.ts` sets `event.context.waitUntil` on every request to `waitUntil` from `@vercel/functions`, which finds the current request's Vercel context when it's called and does nothing off Vercel (`bridgeWaitUntil` in `server/utils/platform-wait-until.ts`). Every `event.waitUntil()` in the project works on Vercel now, and nothing changes elsewhere.

**See it**: after the site has been idle for 6+ minutes, open any page, wait 5 seconds, then run `curl -sI "https://musicrecs.ellenchen.dev/api/stats" | grep -i server-timing`. `db-first` should be a few milliseconds (Neon already awake), not near a second.

## 21. MBIDs: an artist's ID, not its name

> **Frontend analogy**: a list's `key`. Rendering by display name (`key={user.name}`) breaks the moment two users share a name; React needs a stable ID that no other item has. An **MBID** (MusicBrainz Identifier) is that key for artists, records and songs across the open music world.

An MBID is a UUID that MusicBrainz gives each entity, for example `42dd1862-7255-47ed-8584-651abce3bf53`. It never changes, even when the artist is renamed, and it is the same everywhere: ListenBrainz, Wikidata and many other services key their data by it.

- **Why the app switches to it**: names are ambiguous. "Jungle" matches the UK duo and Jungle Brothers; "Steve Lacy" matches the singer and a jazz saxophonist. A name is what a person types; an MBID is what they meant. Last.fm hid this by guessing from the name; MusicBrainz shows every candidate with a disambiguation line ("US jazz saxophonist") and lets us keep the choice.
- **How it travels**: type-ahead shows name plus disambiguation; the chosen MBID goes into the URL with the name (`?seed=Jungle&mbid=…`), so a shared link always means the same artist. The database stores data by MBID; the name is only for display.
- **Visitor input**: anything in a URL can be edited, so an "MBID" may be garbage. `shared/utils/mbid-batches.ts` sends only well-formed MBIDs upstream, each once, in batches the APIs accept.

**See it**: open `https://musicbrainz.org/search?query=steve+lacy&type=artist`. Each row is a different artist with its own MBID in the link; the disambiguation column tells them apart.

## 22. Replacing a data source: switch, measure apart, then delete

> **Frontend analogy**: moving from one state library to another. You don't rip the old one out first: the new one runs beside it behind the same components, each screen moves over and gets tested, and only when nothing imports the old store do you uninstall it.

Last.fm put its API behind a paid plan, so the data moved to MusicBrainz and ListenBrainz in phases (`docs/plans/replace-lastfm.md`). Three habits made it safe:

- **Side by side first**: new tables (`mb_*`) and a new pipeline ran next to the old ones, so each phase could ship with all tests green. The old code went only when no route used it (phase 7).
- **A new source is a new algorithm version**: the ranking rules didn't change, but the similar lists did, so v3 got its own label. Blind-test ratings are stored with the version, and the results page keeps v2's numbers apart instead of mixing two different recommenders into one average.
- **Delete data last, and on purpose**: dropping the four Last.fm tables (migration 0012) removes rows for good, unlike deleting code, which git keeps. It runs after the code that read them is gone, and production runs it only when someone chooses to.

**See it**: run `pnpm db:studio` and look at the table list: only `mb_*` tables hold artist data now. On the live site, `/stats` lists v2 and v3 separately once v3 has rounds.

## 23. A NestJS worker: modules, dependency injection and an OpenAPI contract

> **Removed on 2026-12-10** with the rest of `api/` (section 32). Kept as the record of how Nest's modules and DI work; the files it names are gone.

> **Frontend analogy**: Vue's `provide()` / `inject()`, made the backbone of the app. A component asks for "the store" and doesn't care who built it, and a test can provide a fake instead. In Nest every class asks for its dependencies in its constructor, and the framework builds and hands them over.

`api/` is a second backend next to Nitro, but not a second public API. Nitro runs as serverless functions on Vercel: each request gets a short-lived function, and nothing keeps running after the response. Work that must run for a long time or at a steady pace (calling MusicBrainz at 1 request a second, refreshing stale caches, computing trending) needs a process that stays up. That is `api/`: a worker with job queues, plus a small admin API. Splitting by *runtime*, not by framework, is why there are two backends: visitors only ever talk to Nitro, so the cookie, CSRF and rate-limit code isn't duplicated.

Three Nest ideas carry it:

| Idea | What it is | In this project |
|---|---|---|
| **Module** | A box that declares which controllers and providers belong together and which it exports | `HealthModule`, `DbModule` (marked `@Global`, so every module can inject the database) |
| **Provider** | Anything Nest can build and inject: a service class, or a value under a token | `HealthService`; the Drizzle client under the `DB` token (a plain object has no class to use as its key) |
| **Controller** | Maps HTTP to a method; holds no business rules | `HealthController`: `GET /v1/health` |

**Why a token and `@Inject(DB)`?** Nest normally finds a dependency by the constructor parameter's *type*, which only exists at runtime because SWC emits decorator metadata (`emitDecoratorMetadata`). esbuild can't emit it, so tsup and Vitest compile through `unplugin-swc`. A type like `Db` is erased at runtime, so the database needs an explicit token.

**Testing the real app**: `Test.createTestingModule({ imports: [AppModule] })` builds the same module tree as production, and `.overrideProvider(DB).useValue(fake)` swaps one piece, here a database that always fails, to check the 503 path. `supertest` sends real HTTP requests to the app without opening a port. These are *integration tests*: routing, the global `/v1` prefix, status codes and JSON all run for real. Unlike the Nitro routes, which are checked by hand with `curl`, these routes are tested end to end.

**OpenAPI as a contract**: each response is a zod schema (`health.schema.ts`). It types the controller, and `z.toJSONSchema(schema, { target: "openapi-3.0" })` turns it into the Swagger documentation, so a single definition drives both. The full document is saved to `api/openapi.json` as a *file snapshot* (the same mechanism as Jest snapshots): a route that changes without regenerating the file fails the test, locally and in CI. Other teams, or a generated typed client, read that file instead of reading the code.

**Alternatives**:
- `class-validator` DTOs are Nest's default. They are a second validation library next to zod, and the rest of the project already speaks zod.
- `nestjs-zod` would generate the DTOs, but it doesn't support Nest 12 yet.
- Express alone has no modules or DI, so the layering would rest on conventions.

**See it**:
- `pnpm --filter @music-recs/api dev`, then open http://localhost:3001/docs and try `GET /v1/health`.
- `curl -i http://localhost:3001/v1/health` should answer 200. Run `pnpm db:down` and call it again: it now answers 503, and the log says why.

## 24. Index design: one index per query that needs it, proven with EXPLAIN

> **Frontend analogy**: an index is a `Map` you keep next to an array. `songs.find(s => s.id === id)` walks the whole array; `songsById.get(id)` jumps straight there. The `Map` costs memory and has to be updated on every push, so you build one only for lookups you actually do.

Collections (migrations 0013–0015) add two tables. It's a deliberately small practice feature: one collection per visitor, at most 20 songs. Every constraint is there to stop a bug, not just to describe the data:

| Rule | How | Stops |
|---|---|---|
| One collection per visitor | unique `(visitor_id)` | Two requests at once each seeing "no collection yet" and both creating one |
| A song appears once per collection | primary key `(collection_id, itunes_id)` | A double click saving it twice |
| One song per artist per collection (migration 0015) | unique `(collection_id, artist_mbid)` | The Save button, which names the artist, meaning two different things |
| At most 20 songs | unique `(collection_id, position)` + `check (position between 0 and 19)` | A 21st song, even from two saves at the same moment |
| Name 1–60 characters | `check` constraint | Bad data from any code path, not just the one route that validates |

**Limits that hold under concurrency.** "Count, then insert if under the limit" has a gap: two requests both count 19 and both insert, leaving 21. Code would need a lock to close it (`SELECT … FOR UPDATE` on a parent row, or an advisory lock). Here the database closes it instead: 20 allowed positions, each used at most once, leave room for exactly 20 rows; a unique `visitor_id` leaves room for one collection. The service still counts first, but only to give a friendly message; the constraint is the guarantee. The test `lets only one of two simultaneous creates through` fires two inserts at once with `Promise.allSettled` and checks that exactly one wins.

**Why a separate `collections` table for one list?** Saved songs could hang off `visitor_id` directly. The table is there so that allowing more lists later means changing a constraint (drop the unique `visitor_id`, widen the `check`) in a new migration, not moving every saved song to a new shape.

**The saved song comes from the server.** The client sends only the artist's MBID; the server copies the title, preview and cover from `mb_artist_songs`. A client that could send its own title and URL could put anything into other visitors' trending list. There is no FK to `mb_artists` because cache rows may be deleted, but saved songs must stay.

**No extra indexes.** Postgres does *not* index a foreign key column by itself, and every query here filters by one. But a composite index also serves queries on its *leading* column, so:

- The unique `collections_visitor (visitor_id)` also serves "this visitor's collection" and the cascade when a visitor is deleted.
- The primary key `(collection_id, itunes_id)` and `(collection_id, position)` both serve "this collection's songs".

Column order matters: an index on `(position, collection_id)` couldn't serve a lookup by `collection_id` alone, just as a phone book sorted by last name can't find everyone named "Ellen".

**Measured** on 100,000 visitors, each with one collection of 10 songs (1,000,000 songs), with `pnpm db:explain-collections`. "Without" drops the index inside a transaction that is rolled back:

| Query | With the index | Without | Plan without |
|---|---|---|---|
| A visitor's collection | 0.02 ms | 3.5 ms | Seq Scan over 100k rows |
| One collection's songs in order | 0.05 ms | 17.2 ms | Parallel Seq Scan over 1M rows, 2 workers |
| Deleting a visitor: the FK cascade on `collections` | 0.06 ms | 3.6 ms | The cascade trigger scans the table |

Single runs vary (the first version of this table measured 31.7 ms for the second query on a colder cache), so compare the orders of magnitude, not the decimals.

The gap grows with the table: a Seq Scan reads every row, so 10× the data is 10× slower, while an index lookup stays almost flat (a B-tree over a million rows is about three levels deep).

**What wasn't added, and why**:
- **An index for sorting songs**: the songs query still has a `Sort` step after the index lookup, but sorting at most 20 rows takes microseconds. Every index slows every insert and takes disk, so it has to earn its place.
- **`blind_tests (visitor_id)`**: the cascade on visitor delete would scan `blind_tests`, but the app never deletes visitors, and every `blind_tests` query filters by its primary key. It's worth adding the day a "delete my data" route exists.
- **The trending index**: `(added_at)` in Part 5 for a 7-day window, replaced by `(itunes_id, added_at)` when trending became all-time; each measured against the query it serves (section 30).

**Read an EXPLAIN like this**: read from the innermost node outward. `Seq Scan` reads the whole table; `Index Scan` or `Bitmap Index Scan` reads only matching entries. `actual time` is real milliseconds; `cost` is only the planner's estimate. `Trigger for constraint …` lines are the time spent by foreign keys.

**See it**: run `pnpm db:explain-collections` (it creates `music_bench` and seeds it on the first run, about 10 s), then `pnpm db:studio` with `DATABASE_URL` pointed at `music_bench` to browse the rows.

## 25. A service that stays correct under concurrency: constraints, row locks and idempotency

> **Frontend analogy**: two tabs each read a list from localStorage, add an item and write it back; the second write silently drops the first tab's item. A server has the same problem with two requests, and the fix is to make one wait for the other.

`server/services/collections.ts` reads and changes a visitor's one list. Four ideas carry it:

**1. Constraints guarantee, locks make it smooth.** Saving a song is "read the songs, pick the next position, insert". Without coordination, two saves read the same list and both pick position 3:

- the unique `(collection_id, position)` makes the database refuse the second one (`23505`), so the data is never wrong;
- but the visitor sees an error although there was room.

`lockCollection` closes that gap with `SELECT … FOR UPDATE`: the first transaction to read the collection row holds a lock on it until it commits, and the second waits at that line, then reads a list that already has the first song. Requests for different visitors lock different rows, so they never wait for each other.

**2. Prove the test can fail.** A concurrency test that passes may only mean the requests happened not to overlap. Remove `.for("update")` and run `pnpm vitest run --project db server/services/collections.db.test.ts`: "saves different songs sent at the same moment" fails with `Key (collection_id, position)=(…, 1) already exists`. The first version of that test saved two songs into an empty collection and passed even without the lock: creating the collection made the second request wait on the unique `visitor_id` until the first committed, which lined them up by accident. The test now starts with one song saved, so nothing but the lock orders them.

**3. Idempotent writes.** Requests get retried: a double click, a flaky phone connection, a client that resends after a timeout. Each write is designed so that doing it twice ends in the same state as doing it once:

| Operation | Done twice | Why not an error |
|---|---|---|
| Save an artist already saved | Returns the list unchanged, keeps the first song and `added_at` | The visitor's intent ("this artist is saved") is already true |
| Unsave an artist that isn't saved | Returns the list unchanged | Same: "this artist isn't saved" is already true |

Reading is *safe*: `getCollection` never creates rows, so a crawler or a prefetch can call it any number of times.

**4. Rewrite instead of shifting.** Removing song 2 of 5 means songs 3–5 move up one. `UPDATE … SET position = position - 1` looks right, but Postgres checks a unique constraint row by row while the statement runs, so moving 4 → 3 can collide with 3 before 3 has moved to 2. Instead, `rewrite` deletes the collection's rows and inserts them again in the new order, inside the same transaction. With at most 20 rows that costs nothing, and `added_at` is copied over so trending (Part 5) still knows when each song was saved.

**The client chooses the artist, not the song.** `saveSong` takes only the artist's MBID and copies the title, preview and cover from `mb_artist_songs`, the cache the server filled itself. An artist whose song hasn't been looked up, or isn't on iTunes, can't be saved (`SongUnavailableError`).

**Errors are names, not status codes.** The service throws `SongUnavailableError` and `CollectionFullError`; the routes turn them into 422 and 409 (`server/utils/collection-route.ts`). The service doesn't know about HTTP, so its tests don't either.

**See it**: run `pnpm test:db`, then remove `.for("update")` in `lockCollection` and run it again to watch the concurrency test fail.

## 26. Route integration tests, and designing the routes

> **Frontend analogy**: unit tests check a component's helper functions; Playwright checks the page in a browser. Integration tests for routes sit between them, like rendering a component with its real store and router instead of mocks: everything the route touches runs for real, only the browser is left out.

### What each layer of tests proves

| Test | Proves | Misses |
|---|---|---|
| `server/db/collections.db.test.ts` | The database refuses bad data | Everything above the database |
| `server/services/collections.db.test.ts` | The rules: idempotency, the cap, locks | HTTP: status codes, cookies, CSRF, rate limits |
| `tests/api/collection.api.spec.ts` | What a client sees: status codes, JSON, the `Set-Cookie` header, a cross-site POST refused, 429 with `Retry-After` | The page |

Until now Nitro routes were checked by hand with `curl`. A route has its own ways to break that the layers below can't see: a missing `assertSameOrigin`, a rate-limit name typo, an error mapped to the wrong status, a cookie set on a GET.

### Why Playwright and not Vitest

`@nuxt/test-utils` can start the server inside Vitest, but that builds Nuxt again in `pnpm test`. Playwright already builds the production server, points it at the seeded `music_e2e` database and blocks every outside API (`playwright.config.ts`). Its `request` fixture sends plain HTTP with a cookie jar and no browser, so an `api` project reuses all of that. Each test's `request` has its own cookies, so each test is a new anonymous visitor, and a second visitor is `playwright.request.newContext()`.

The cost: these tests need a build, so they run with `pnpm test:e2e` (and `pnpm test:api`), in CI's E2E job, not in the quick `pnpm test`.

**Testing the tests again**: with `assertSameOrigin` deleted from the save route, the CSRF test fails, so it guards something real.

### Designing the routes

| Route | Why this shape |
|---|---|
| `GET /api/collection` | Singular: each visitor has exactly one list, found by the cookie, so there's no ID in the path. When more lists are allowed, `/api/collections/:id` joins it |
| `PUT /api/collection/songs/:artistMbid` | Save. PUT means "make this resource exist as I describe": repeating it changes nothing |
| `DELETE /api/collection/songs/:artistMbid` | Unsave, on the same URL |

**A toggle button, two methods.** The card's button flips between Save and Saved, like follow/unfollow, but the API has no `/toggle`. A toggle isn't idempotent: if a save is retried after a timeout, the second request would unsave. The button knows what the visitor wants (it shows "Save", so they want it saved), so it sends that state: PUT to save, DELETE to unsave. GitHub's API does the same: `PUT` and `DELETE /user/following/{username}`, `PUT` and `DELETE /user/starred/{owner}/{repo}`.

**The URL names the artist** because that's all a card knows: it has the artist's MBID, not the song's iTunes ID. So a collection holds one song per artist (the unique `(collection_id, artist_mbid)`, migration 0015). Saving an artist whose cached song has changed since keeps the song first saved, so the button doesn't flip back to Save.

**Fast clicks are the client's job.** Save, unsave, save in quick succession sends three requests that may arrive in a different order. The server applies them in the order they arrive, so the page must not send a card's next request before the previous one has answered (Part 7).

**Only what the UI uses.** A reorder route was built and then removed: no page offers reordering, and an unused write route is still code to maintain and one more way in. Songs keep the order they were saved in.

Every write answers with the whole collection, so the page can show the server's truth after each click without a second request.

**Status codes say whose fault it is**:

| Status | When | The client should |
|---|---|---|
| 400 | Malformed input (the path isn't an MBID) | Fix the request; retrying won't help |
| 403 | A write from another site | Nothing: it's an attack |
| 409 | The list is full | Tell the visitor to remove a song first |
| 422 | Well-formed, but the artist has no cached song | Hide the Save button for that card |
| 429 | Over the rate limit | Wait for `Retry-After` |

**No cookie, no query.** A read or an unsave without a cookie answers an empty list straight away: a visitor who never saves gets no cookie and no row.

An earlier version passed a stand-in ID instead, the nil UUID `00000000-…`, reasoning that no visitor could have it because real IDs are random. The review (S1) broke that: a cookie is whatever the client sends, and the nil UUID is a valid UUID. An attacker saved songs with `visitor_id=00000000-…`, and every first-time visitor then saw them, and could remove them. **A sentinel must be a value the client can't send.** Better still, have no sentinel: "no visitor" is its own branch in the code, not a special ID in the data. The integration test `a forged cookie can't plant songs…` replays the attack.

**See it**: run `pnpm test:api` (it builds first). By hand, run `pnpm dev`, then:

```bash
curl -s localhost:3000/api/collection
```

## 27. An OpenAPI document for the Nitro API: one zod schema, three uses

> **Frontend analogy**: a component's props types. A parent that passes the wrong prop fails to compile, and the types are also the component's documentation. An OpenAPI document is the props types of an API, written in a format any language can read: which URLs exist, what each one takes, and what it answers.

The worker already has one (section 23). The public API is Nitro's, so the document that matters to other teams is this one, served at `/openapi.json`.

**Why not Nitro's own `defineRouteMeta`?** Nitro reads the object you pass it *at build time*, as plain text: only literals survive. An imported zod schema becomes `undefined`. So every route would need its shapes written twice, once in zod and once in JSON Schema, and the two would drift apart. Instead, the shapes live in `server/contracts/`, and each one is used three times:

| Use | Where | What it guarantees |
|---|---|---|
| Validate requests | The route: `collectionSongParams.parse(...)` | Bad input gets 400 before any code runs |
| Write the document | `server/openapi/document.ts`: `z.toJSONSchema()` for each schema | The document describes exactly what is validated |
| Check real answers | `tests/api/*.api.spec.ts`: `jsonOf(res, recommendationsResponse)` and `eventsOf(res, previewEvents)` in `tests/api/contract.ts` | What the server really sends matches the document |

The third use is a **contract test**: one real request per route against the E2E build. Types alone can't catch drift: a service that starts returning an extra field still compiles. Its answer, though, fails `z.strictObject()` in the test. That is how the document stays honest. (The E2E build can't reach MusicBrainz, so `/api/artists/search` is only checked for its 502. Its 200 has the same schema as `/api/artists/known`, which is checked.)

The shared TypeScript types in `shared/types/` still describe the same answers for the pages. The contract tests keep the two in step: a type that changes changes what the server sends, and the strict schema notices.

**Input and output.** `z.toJSONSchema(schema, { io: "input" })` describes what a *client sends*, before zod's transforms (`?seed=` as one ID or several). `io: "output"` describes what the *server sends*. Requests use input and answers use output.

**Three tests keep the document true** (`server/openapi/document.test.ts`):
- It is a valid OpenAPI 3.2 document: `@readme/openapi-parser` checks it.
- Every file under `server/api/` has an operation. The test reads the folder, so a new route can't be forgotten.
- It matches the committed `public/openapi.json`, a file snapshot as in section 23. If a contract changes and nobody runs `pnpm openapi`, CI fails.

**Streams: why 3.2.** Three routes answer with Server-Sent Events, not one JSON value: `event: preview` then `data: {...}`, again and again. OpenAPI 3.1 can only say "a text/event-stream". 3.2 (September 2025) adds `itemSchema`, which describes *one item* of a stream. Here each item is one of the route's events: `{ event: "preview", data: <JSON> }`, with `contentSchema` saying what the JSON holds. In zod, a stream's contract is a map from event name to schema (`previewEvents`). The API test splits the real stream into events and fails on any event the map doesn't name.

**3.x rather than 3.0.** OpenAPI 3.1 and later use standard JSON Schema, which is what zod emits. 3.0 has its own dialect (`nullable: true` instead of `type: ["string", "null"]`). Nest's Swagger module still writes 3.0, which is why section 23 converts to it. Tools are still catching up with 3.2: a viewer that doesn't know `itemSchema` may show the streams without their events.

**Alternatives**:
- **Design-first**: write the YAML by hand, then generate code from it. Good when several teams agree on an API before anyone builds it. Here one person writes both sides, and code-first can't drift.
- **`zod-openapi`**: a library that builds the whole document from zod. It is good, but the builder here is about 100 lines and shows what a document is made of.
- **Nitro's `experimental.openAPI`**: it lists the routes automatically, but has no shapes, for the reason above.
- **tRPC or oRPC**: typed calls from one TypeScript client, with no HTTP contract. They don't help a client written in another language.

**See it**:
- `pnpm dev`, then open http://localhost:3000/openapi.json.
- Load it into https://editor.swagger.io with File → Import file → `public/openapi.json`, to browse it and try the calls. Importing the file beats copying the page: a copy that misses the end loses `components.schemas`, and every `$ref` then fails with "Could not resolve reference". The editor (5.11) reads 3.2 but doesn't draw `itemSchema` yet, so the three streams show as `text/event-stream` without their events.
- Change a description in `server/contracts/collection.ts` and run `pnpm test:unit`: the snapshot test fails. `pnpm openapi` rewrites the file.
- Delete `score` from `recommendationsResponse` and run `pnpm test:api`: the contract test fails with `Unrecognized key: "score"`, because the server still sends it.

## 28. A job queue in Redis: work at an outside API's pace, with retries

> **Removed on 2026-12-10** (section 32).

> **Replaced in Part 5c** by a queue in Postgres (section 31). Kept as the record of how BullMQ works; the files it names are gone.

> **Frontend analogy**: a debounced, retried fetch queue, like the one you'd write so a search box doesn't hammer an API. Clicks go into a list, a single loop takes one item at a time, waits between them, and puts a failed one back with a delay. A job queue is that list, kept outside the process so it survives a restart and several processes can share it.

**The problem.** MusicBrainz allows one request a second per IP, and often answers 503 "busy". When a visitor's request calls it directly, the visitor waits, and a 503 becomes an error on their page. Moving the call into a queue means nobody waits on it: the worker fills the cache tables (`mb_artists`), and the pages read from those.

**The pieces** (`api/src/musicbrainz/musicbrainz.queue.ts`):

| Piece | What it is | Here |
|---|---|---|
| **Queue** | A list of jobs, stored in Redis | `musicbrainz` |
| **Job** | One unit of work: a name and some JSON | `warm-artist` `{ mbid }`: fetch one artist's name and tags |
| **Producer** | Code that adds jobs | `MusicbrainzJobs.warmArtist(mbid)` |
| **Worker** (consumer) | A loop that takes the next job and runs it | `MusicbrainzProcessor.process(job)`, which calls the Nuxt app's own `getArtistsByMbid` |

**Four settings carry the design:**
- **Rate limiter**: `limiter: { max: 1, duration: 1100 }` means one job every 1.1 seconds. The extra tenth is margin: the window starts a few milliseconds before our request leaves, and with exactly 1000 ms a test measured 985 ms between two requests. BullMQ keeps the count in Redis, so the limit holds across processes: run three copies of the worker and MusicBrainz still sees one request a second. That only works if each job makes at most one request, so `warm-artist` looks up one artist.
- **Retry with backoff**: `attempts: 5, backoff: exponential, 1000` means that after a failure the job waits 1 s, then 2 s, 4 s and 8 s. A 503 is "try later", so it is retried.
- **Errors not worth retrying**: a 400 would fail the same way every time. Throwing BullMQ's `UnrecoverableError` fails the job at once instead of spending four more requests.
- **Deduplication**: the job ID is `warm-artist-<mbid>`, so asking for an artist who is already waiting adds nothing. This is the queue's version of the idempotency in section 25. (BullMQ reserves `:` for its own key names, hence the dash.)

**Why Redis, not another Postgres table?** This is the SQL vs NoSQL question in small:
- **Postgres can be a queue.** `SELECT … FOR UPDATE SKIP LOCKED` lets several workers each take a different row, and libraries such as pg-boss build on it. You get one less service to run, and jobs live in the same transactions as the data.
- **Redis is in memory and built for this.** It handles thousands of small writes a second, has timed keys (for delays and backoff), and sends events when jobs finish. BullMQ adds a shared rate limiter on top. A job queue is short-lived data that changes constantly, which is Redis's strength. Postgres's strength is data you keep, with relations and constraints.
- **What Redis costs here**: one more service to run (Docker locally, a hosted Redis in production), and jobs that aren't in Postgres's transactions. That is why visitors' data never goes to Redis: the cache and the collections stay in Postgres. Only the work queue lives there, and losing it would cost only a re-fetch.
- **Mongo** wouldn't help: the data is relational (artists, similar artists, songs) and needs transactions.

**Tested against the real thing** (`api/test/musicbrainz-queue.int.test.ts`): a real Redis (database 1, emptied before each test), the real `music_test`, and a fake MusicBrainz that records when it was called. Four jobs at once arrive at least 1000 ms apart. A 503 is called again a second later. A 400 is called once. Remove the limiter, and the gaps drop to 3 ms and the test fails.

## 29. Handing work to the worker: a table as the outbox, and timed jobs

> **Removed on 2026-12-10** (section 32): the table and the worker are gone.

> **Changed in Part 5c** (section 31): the outbox table is now the queue itself, so nothing is handed over and the job schedulers are a timer in the worker. The reasons for a table Nitro writes still hold.

> **Frontend analogy**: an offline-first app that can't reach the server writes the change to IndexedDB ("outbox"), and a background sync sends it later and deletes it once the server took it. Here Nitro is the app that can't reach the queue (Vercel has no Redis client), the table `artist_warm_requests` is the outbox, and the worker is the background sync.

**The problem.** When MusicBrainz is busy, a recommendation is built from the seed as stored: the list still works, but the seed's tags stay missing. The work should be done later, by the worker, at MusicBrainz's pace. How does Nitro tell the worker?

| Option | Cost |
|---|---|
| Nitro adds to the Redis queue directly | Vercel needs a Redis client and a Redis it can reach; each request opens a connection |
| Nitro calls an HTTP endpoint on the worker | The worker must be up at that moment, and needs an endpoint guarded from the public |
| **Nitro writes a row in Postgres, the worker polls** | Up to 10 seconds of delay. Nitro already talks to Postgres; a row waits even while the worker is down |

**The hand-off** (`server/cache/warm-requests.ts`, `api/src/maintenance/maintenance.queue.ts`):
- Nitro: `insert … on conflict do nothing`. One row per artist, whatever the number of visitors who hit the busy seed.
- Worker, every 10 seconds, in **one transaction**:
  1. `select … for update skip locked limit 100`: take the oldest rows and lock them.
  2. Add a `warm-artist` job for each to the MusicBrainz queue.
  3. Delete the rows, then commit.
- **Order matters.** If Redis fails in step 2, the transaction rolls back and the rows wait for the next round. Deleting first would lose them: a test makes the queue fail and checks the row is still there.
- **`SKIP LOCKED`.** Two workers draining at once each take rows the other hasn't locked, instead of both handing over the same ones. A test runs two drains at once and counts each artist once; without the lock, each is handed over twice.
- **What if the commit fails after step 2?** Then the next round adds the same artists again, which the queue's job IDs (`warm-artist-<mbid>`) make harmless. "At least once" delivery plus idempotent jobs: the usual pairing.

**Timed jobs: job schedulers, not `setInterval`.** The worker registers two schedules in Redis (`queue.upsertJobScheduler`):
- `drain-warm-requests` every 10 seconds.
- `refresh-stale` every hour: up to 60 artists whose MusicBrainz data passed 30 days, oldest first. That is a minute of MusicBrainz an hour, so the rest stays for visitors' artists. Artists never looked up (they're only in a similar list) are skipped: there are many and most are never needed. An artist MusicBrainz no longer returns (merged or deleted) is marked as looked up anyway, keeping its stored data: otherwise it would stay the oldest and take a slot every round, which the review of this part caught.

A `setInterval` would run in every copy of the worker, so with two copies every round would run twice. A scheduler is one record in Redis under a fixed ID: any number of workers, or restarts, share the same schedule and each round is one job that one worker takes. The rounds have their own queue, `maintenance`, so they don't use up the MusicBrainz queue's one-a-second limit. Finished rounds are deleted (`removeOnComplete`): at one every 10 seconds they would otherwise fill Redis's memory with 8,640 jobs a day, which is how running the worker found this.

The schedules are registered in `main.ts`, not in a module: the tests build the same `AppModule`, and their apps must not start timed jobs that call the real MusicBrainz.

**See it**:
- `pnpm db:up`, `pnpm db:migrate`, then `pnpm --filter @music-recs/api dev`.
- Write a request as Nitro would. Within about 10 seconds the row is gone and the artist has tags:
  ```bash
  docker compose exec db psql -U app -d music -c "insert into artist_warm_requests (mbid) select mbid from mb_artists where info_fetched_at is null limit 2 returning mbid"
  ```

## 30. An aggregate query, and when an index helps it

> **Frontend analogy**: `songs.filter(s => s.addedAt >= weekAgo)` then a `reduce` into counts per song, then `sort` and `slice(0, 10)`. An index can only speed up the `filter`: it finds this week's rows without walking the whole array. The `reduce` and the `sort` still touch every row it finds.

**The query** (`server/services/trending.ts`): `WHERE added_at >= now - 7 days`, `GROUP BY itunes_id`, `HAVING count(*) >= 2`, `ORDER BY saves desc, last saved desc, itunes_id`, `LIMIT 10`. Each saved row is one visitor's save: one collection per visitor and a song at most once in it, so `count(*)` counts visitors. The title and preview come from the latest save, because the song cache may have refreshed between saves. The query counts first and only then looks up those details for the ten winners (a `lateral` join): taking them for every song in the window with `array_agg` sorted all 78,000 rows and spilled to disk, about 110 ms against about 35.

**Measured** (`pnpm db:explain-collections`: a million saved songs over 90 days, a few songs saved by thousands, 78,000 saves in the last week):

| | Pages read | Time |
|---|---|---|
| Index on `added_at` | 1,370 | about 30–37 ms |
| No index | 28,000–157,000 | about 190–860 ms |

The script runs the route's own SQL (`trendingQuery`), not a copy: an earlier copy measured one aggregate where the route had five, and logged a number the route never reached.

**What the numbers say:**
- **The index does two jobs.** It finds this week's rows, and it finds each winner's latest copy (`added_at = last_saved_at`). Without it, each of the ten lookups walks the whole table, which is why "no index" swings so widely. Grouping 78,000 rows is left, and no index removes that.
- **The index helps only because rows arrive in time order.** This week's saves were appended last, so they sit together on disk. With the same rows stored in random order, the index still finds 78,000 rows, but they are spread over almost every page, and it read nearly as many pages as the full scan. Postgres tracks this as the column's *correlation* (`pg_stats.correlation`), and the planner uses it.
- **Why only `(added_at)`, not `(added_at, itunes_id)`**: a second column helps only if the query could be answered from the index alone (an index-only scan). This one also needs the title, preview and cover from each row, so it reads the table anyway, and the bigger index would only cost more on every save.
- **On Neon, pages matter more than local milliseconds**: a page not in memory comes from remote storage.
- **About 35 ms is left, on every request**, for a list that is the same for everyone and changes slowly. So it is computed about once a minute instead (below).

**Update 2026-12-14: all time, and a different index.** Trending now counts every save, so a quiet week can't empty the list. Without a time filter, `(added_at)` has nothing left to find, and the whole table has to be counted. Two ways to count it, measured on the same million saves:

| | Plan | Time |
|---|---|---|
| No index for it | Read every row, count in a hash table (spills to disk: 192,000 songs), sort | about 425 ms |
| Index on `(itunes_id, added_at)` | Read the index in song order, count each song as its rows go by, never touch the table | about 175–215 ms |

> **Frontend analogy**: counting votes from a pile of ballots needs a tally sheet (the hash table). If the ballots arrive already sorted by candidate, you count one candidate, write the total, move on: no tally sheet. An index is the ballots, sorted.

- **Index-only scan**: both columns the count needs (`itunes_id`, `added_at`) are in the index, so the table itself isn't read for the count.
- **The same index finds each winner's latest copy** (`itunes_id = … and added_at = …`). Without it, `pnpm db:explain-collections` measured 1,160 ms: each of the ten lookups walked the whole table.
- **Not chosen: a counter table** (one row per song, +1 on save, −1 on remove, in the same transaction). Reads would take under a millisecond whatever the size, at the cost of a second write per save and a test that the counts never drift from the rows. Counting on read stays simpler while the CDN asks once a minute; the counter is the next step if the count grows slow. (Decided 2026-12-14, `docs/ai-log.md`.)

**Two traps the measurement fell into first** (worth knowing for any benchmark):
- **A seed that wasn't random.** `cross join lateral (select random() …)` that doesn't refer to the outer row gets cached by Postgres (a "Memoize" node), so every collection got the same ten songs at the same ten times. The first numbers measured that, not reality. Fixed by calling `random()` in the select list. Always check the seeded data (`count(distinct …)`, `min`/`max`) before trusting a plan.
- **"Without the index" that still had an index.** A constraint added later, `collection_items_artist (collection_id, artist_mbid)`, also starts with `collection_id`, so dropping the other two left the planner a third way in. The script now drops all three.

**Counting people without accounts** (found by the review): a visitor is just a cookie, and a save without one makes a new visitor. So "saved by 2 visitors" meant "2 requests without a cookie", and one script took #1 in a second. This is the "Sybil" problem (one person posing as many); without accounts there is no full defense, only cost.
- **Kept**: one address may make at most 20 new visitors an hour (`newVisitor` rate limit). It also stops a script from filling the database with visitors.
- **Tried and removed**: counting a save only if its visitor was a day old. It needed a join over every visitor ever, about 390 ms and growing with the site's age, or a copied column and three migrations. For a side project whose list can only show real songs (titles and links come from the server's cache, never from the request), the risk didn't pay for that.

**Computing it once a minute: the CDN** (Part 5b). Three ways to stop recomputing a shared, slow-changing answer per request:

| | CDN cache (chosen) | Snapshot table the worker writes | Redis sorted set |
|---|---|---|---|
| How | `Cache-Control: public, max-age=0, s-maxage=60, stale-while-revalidate=300` | A job writes the top 10 every minute; the route reads 10 rows | `ZINCRBY` on save, a set per day for the 7-day window |
| Database load | About once a minute per region | Once a minute, plus 10 rows per request | Almost none |
| Costs | One header | A table, a migration, a schedule, and the worker deployed first | Redis in Nitro, day buckets, removing on unsave |
| Fits when | Everyone gets the same answer | The result is expensive and many routes read it | Writes are many and the order must be live |

> **Frontend analogy**: `s-maxage` is like caching a `fetch` in a service worker, but in the CDN, shared by every visitor; `stale-while-revalidate` is SWR's "show the old data, refetch in the background".

- `max-age=0` is for the browser (ask again each time), `s-maxage` for shared caches (the CDN). A request the CDN answers never reaches Nitro, so it skips the rate limit's write too.
- **Set only on success, in the handler**, not in `routeRules`: a 429 is one address's answer, and cached at the CDN it would reach everyone for a minute. A test checks that a 429 carries no public cache header.
- Redis would earn its place with many writes and a live order (a game's leaderboard). Here it would be Redis for its own sake.

**See it**: `pnpm db:explain-collections` prints both plans. `curl -i localhost:3000/api/trending` answers the list with its `cache-control` header, empty until two visitors save the same song. (Locally nothing caches it: the CDN exists only on Vercel.)

## 31. Taking Redis out: the queue in Postgres

> **Removed on 2026-12-10** (section 32): the queue went too.

> **Frontend analogy**: you added a state library for one list, then noticed the list was already in a `useState` you kept in sync with it. Deleting the library leaves one source of truth and nothing to sync.

**What Redis was doing.** Only BullMQ's queue for the worker. And Postgres already held a queue: Nitro writes `artist_warm_requests`, the worker moved those rows into Redis every 10 seconds, then BullMQ handed them back to the same worker. Two queues, and a round trip between them.

**What it cost, measured**: an idle worker (no visitors, no jobs) sent Redis about 1,100 commands in two minutes, mostly the 10-second hand-over round: about 24 million a month. Hosted Redis priced per command would charge for that while nobody uses the site. Plus a second service in Docker, CI and production, and a Redis database per test run.

**What BullMQ gave, and what replaces it** (`api/src/warm/warm-queue.ts`):

| BullMQ | Postgres queue |
|---|---|
| A limiter shared in Redis by every worker process | A loop in one process that waits 1.1 s after each lookup. Only one worker runs; a second would double the pace, which the comment says |
| `attempts`, exponential `backoff` | Columns `attempts` and `run_after`: a temporary error sets `run_after = now + 2^attempts s`; the loop only takes due rows |
| `UnrecoverableError`, and failed jobs kept a week | A 400 or the fifth failure deletes the row, with a warning in the log, and marks the artist as looked up so the hourly refresh waits 30 days before asking again (the review caught it asking every hour) |
| Job ID for deduplication | The table's primary key, `mbid`, with `on conflict do nothing` |
| Job schedulers | `setInterval` for the hourly refresh; it only inserts rows, so two would be harmless |
| Jobs survive a restart (Redis's append-only file) | Rows are in Postgres; a lookup that stops halfway rolls back and runs again |

**Taking the next job**: in one transaction, `select … where run_after <= now order by requested_at limit 1 for update skip locked`, look the artist up, then delete or reschedule the row. The row stays locked for the lookup, so no one else takes it; `SKIP LOCKED` lets another worker take the next artist instead of waiting. (Without it, Postgres still wouldn't hand out the same row twice: the second worker waits, sees the row gone, and takes the next. `SKIP LOCKED` is about waiting, not about duplicates, and the test checks exactly that.)

**When Redis would earn its place again**: many workers sharing one rate limit, thousands of jobs a second, or jobs that need to fan out events. None is true for a site with a few visitors and one outside API at one request a second.

**See it**: `pnpm db:up`, `pnpm db:migrate`, `pnpm --filter @music-recs/api dev`, then add two requests; within about 10 seconds (the idle loop's nap) the rows are gone and the artists have tags:
```bash
docker compose exec db psql -U app -d music -c "insert into artist_warm_requests (mbid) select mbid from mb_artists where info_fetched_at is null limit 2 returning mbid"
```

## 32. No background work at all: a read-through cache is enough

> **Frontend analogy**: SWR or TanStack Query with `staleTime`. Nothing refetches on a timer in the background; a stale entry is refetched when a component reads it. If the fetch fails, the old data stays on screen and the next read tries again.

**The question that should have come first**: not "where do we host the worker" but "does this work need to happen ahead of time?" The worker did two jobs:
1. **A seed's tags missed while MusicBrainz was busy.** The recommendation still works from the stored seed. The busy answer doesn't mark it as looked up, so the next request that reads it asks MusicBrainz again (`getArtistsByMbid` is cache-aside: fresh rows from Postgres, missing or stale ones from the API). A test checks exactly this: busy, then the next request fills in the tags.
2. **Artists past 30 days, refreshed every hour ahead of time.** The same read refreshes them when someone needs them. Refreshing artists nobody is looking at was work for no one.

**What made it safe to drop**:
- The site-wide MusicBrainz budget already lives in Postgres (`server/services/external-budget.ts`: 60 a minute for the site, 15 per visitor), so serverless instances don't exceed MusicBrainz's limit together. The worker's "one process at one request a second" wasn't the only thing standing between us and a ban.
- Few visitors: no request waits long for a refresh it triggers, and a slow refresh is one request's cost, not a queue's.

**What it cost to find out**: a NestJS worker, a BullMQ queue in Redis, then a Postgres queue, each built and tested before the measurement that undid it. Kept in git and in sections 23, 28, 29 and 31. The habit worth keeping: before adding a moving part, write down what breaks without it, and check that against how the existing code already behaves.

**When to bring background work back**: a measured problem, such as visitors waiting on refreshes, or one site-wide budget not enough. The cheapest steps first: `waitUntil` after a response in Nitro, or a daily Vercel Cron, not a new service.

## 33. Optimistic UI, and writes in click order

> **Frontend analogy**: TanStack Query's `onMutate` / `onError` rollback, or a "Like" button that turns red before the request returns.

**The idea**: the button shows what the visitor asked for at once (`wanted`), and the server's answer becomes the truth when it arrives. `app/stores/collection.ts` keeps two things apart:
- `songs`: the last list the server sent back.
- `wanted`: clicks the server hasn't confirmed yet, artist → saved or not. `isSaved` reads `wanted` first, then `songs`; `count` adds the difference.

**Why a queue**: three quick clicks send PUT, DELETE, PUT. If they run at the same time, the answers can come back in any order, and the server may finish on DELETE while the button says Saved. The store chains each write onto the previous one (`queue = queue.then(write)`), so the server sees them in click order and ends where the last click left it. The test "sends quick clicks one at a time, in order" fails as soon as the chain is replaced by `Promise.all`.

**When a write fails**: only the newest click for that artist clears `wanted` and reports the error, so an old write finishing late can't undo a newer click on screen. With `wanted` cleared, the button falls back to `songs`, which is the server's last word: the click is undone without remembering what came before it.

**Alternatives**:
- *Wait for the server* (disable the button until it answers): simpler, but every Save feels slow on a phone.
- *Cancel the older request* (AbortController): the browser stops waiting, but the server may still have done the write, so order isn't guaranteed.
- *Collapse clicks* (send only the last state after a pause): fewer requests, but a click is lost if the tab closes during the pause. The PUT/DELETE pair is idempotent, so the queue's extra requests are harmless.

**How to check it yourself**: open `/collection`, then in DevTools set the network to "Slow 3G" and press Save on a trending song three times quickly. The button settles on Saved, and the Network tab shows PUT, DELETE, PUT, each starting after the previous one ends.


## 34. API integration tests, and checking that a test can fail

**Frontend analogy**: a component test mounts the component and clicks it; an API integration test does the same to the server: it sends real HTTP requests to the built app (the way `fetch` in the page would) and reads the answer and the database. Nothing inside is mocked: the cookie code, the CSRF check, zod validation and the Postgres transaction all run.

**What each layer proves for the Taste Check**:
- `server/services/blind-tests.db.test.ts` calls the service directly: the rules themselves (three songs, one or two recommended, the control genre, one rating per round).
- `tests/api/blind-tests.api.spec.ts` goes through the route: which status code a client gets (400, 403, 404, 409), who the cookie says you are, and that a refused request leaves the database as it was. A service test can't see these, because the route decides them.

**Checking that a test can fail (a mutation check)**: a new test that passes at once could be passing for the wrong reason. So remove the guard it's meant to protect, rebuild, and watch it turn red; then put the guard back. For the Taste Check:

| Guard removed | Test that turned red |
|---|---|
| `rated_at is null` in the rating update | rated once (409, first rating stays); two ratings at once (200 + 409) |
| `visitor_id = …` in the rating update | another visitor's round answers 404 |
| `assertSameOrigin` in both routes | 403 from another site, nothing written |
| The ratings schema (three whole numbers, 1–5) | invalid ratings answer 400 |
| The route's "no cookie → 404" check | none: the update's `visitor_id` match refuses it too. Removing both turns "rating without a cookie" red (200 instead of 404) |

The last row is the useful kind of surprise: the test is green because there are two layers, not because it can't fail.

**Two ratings at once**: the test sends both with `Promise.all`. The update claims the round with `where rated_at is null`, so Postgres lets only one of them match; the other finds it already rated and answers 409. Without that condition the test turns red: the second rating isn't refused.

**How to check it yourself**: `pnpm db:up`, then `pnpm test:api`. To see one go red, delete `, isNull(blindTests.ratedAt)` in `server/services/blind-tests.ts`, run `pnpm test:api` again (it rebuilds), and restore the line with `git checkout server/services/blind-tests.ts`.
