# Music Recs

![Music Recs: name a few artists or describe a vibe, and get records you can preview](public/og-image.png)

**Live demo: [musicrecs.ellenchen.dev](https://musicrecs.ellenchen.dev/)**

Pick up to three artists you love and get ten records to flip through, each with a 30-second preview and a one-line reason written by AI as you watch. Or describe what you're in the mood for, and an AI agent looks up artists that fit, showing each step as it works. From any record you can **explore** one level deeper, up to three levels, and every level shows artists you haven't seen yet. No account and no sign-in.

> **Status**: a portfolio project (November–December 2026). Recommendations, previews, streamed AI reasons, Explore, the popularity setting, "By vibe" (an AI agent that finds artists from a description), the Taste Check and its public results page, saved songs and the top saves are live. With 32 listeners, recommended songs beat random picks by about a point ([results](#results-algorithm-v2-2026-11-18)). Try it and [see whether the picks fit your taste](https://musicrecs.ellenchen.dev/).

## Features

- **Seed artists**: type-ahead search backed by MusicBrainz, with each match's disambiguation line under its name, so you pick the right Jungle or Steve Lacy. Choose 1–3 artists; they're remembered in the browser.
- **Or describe a vibe**: "By vibe" on the home page takes a sentence ("like Tame Impala, but for running", "lazy jazz for a rainy afternoon"). An AI agent looks up artists on MusicBrainz and ListenBrainz, each lookup shown as it happens, and suggests 1–3 to start from, each with a one-line why. They become your picks: remove any you don't want, then Recommend.
- **A crate of records**: ten recommendations shown like flipping through a record crate. Swipe, drag, click the side covers or use the arrow keys. Each record shows the artist, a representative track, which of your artists it's similar to, and a round play button for the preview.
- **Mainstream ↔ obscure**: a three-stop setting (Obscure / Balanced / Mainstream) re-ranks the records by how many listeners each artist has, while staying among the most similar ones. Explore, the reasons and the Taste Check keep the setting.
- **Explore from here**: dig from any record into artists similar to it, up to three levels deep. Each level excludes everything shown before, so you always get new names. A breadcrumb (`Home › Tame Impala + Kokoroko › Pond`) goes back to any level instantly, without refetching.
- **Shareable URLs**: the URL is the single source of truth (`/recommendations?seed=…&mbid=…&explore=…&popularity=…`, each name paired with its MusicBrainz ID), so reload, Back and shared links all show the same screen, rendered on the server, with a link preview (Open Graph) for chat apps and social sites.
- **Graceful gaps**: no preview in any store shows "No preview" with an Apple Music link; a temporary iTunes error affects only that record and offers a retry; a link with only a name asks which artist it meant.
- **Taste Check** ("Fit your taste?" on the recommendations page): a blind test. Listen to three unnamed songs, rate each 1–5, then see which were picked for you and which were random picks from the same genre. Results feed the eval below.
- **Public results** ([`/stats`](https://musicrecs.ellenchen.dev/stats)): everyone's ratings so far, led by one number (how much higher picked songs scored), with the same numbers per popularity setting and per algorithm version. It links back to your own recommendations.
- **Save what you like**: a heart on each record's cover saves its song to your list of up to 20 ([`/collection`](https://musicrecs.ellenchen.dev/collection)), where you can play or remove it. The heart answers at once and the server catches up; no account, the list follows an anonymous cookie.
- **Top saves** ([`/trending`](https://musicrecs.ellenchen.dev/trending)): the songs most listeners have saved, each by at least two, linked from the home page once there are any.
- **One screen, every size**: both pages fit exactly one viewport from a 320px phone to a 1920px desktop, with motion that respects the system's reduced-motion setting.

## How it works

![Architecture: Nuxt pages call API routes (rate limit, zod, Server-Sent Events). Five services read and write Postgres on Neon, which holds ratings and saved songs and caches MetaBrainz (MusicBrainz and ListenBrainz) and iTunes data, calling them on a miss: Recommendations builds the list, Reasons streams optional AI reasons from Claude Haiku, the By vibe agent lets Claude Haiku choose MusicBrainz and ListenBrainz lookups to find artists, the Taste Check runs the blind test, and Saved songs keeps each visitor's saved songs and counts the top saves](docs/diagrams/architecture.png)

<sub>Source: [`docs/diagrams/architecture.html`](docs/diagrams/architecture.html), drawn with the [diagram-design](https://github.com/cathrynlavery/diagram-design) skill in the site's own colors.</sub>

1. **Similar artists**: for each seed, take ListenBrainz's similar-artists list, built from what its listeners play together (cached in Postgres for 30 days). Every artist is identified by its MusicBrainz ID, so two artists with one name never mix.
2. **Merge by rank**: combine the lists with Reciprocal Rank Fusion, a common way search engines merge ranked lists. Rank *r* in a seed's list scores `1 / (5 + r)`, summed across seeds. Using ranks instead of raw similarity scores keeps one seed from taking most of the spots, while artists similar to several seeds still rank highest.
3. **Exclude**: drop the seeds themselves (by MusicBrainz ID), plus everything already shown when exploring.
4. **Popularity** (optional): Obscure or Mainstream looks up ListenBrainz listener counts for the 30 most similar candidates and re-ranks them by rank again: similarity rank plus popularity rank, the latter weighted double. Balanced is the plain ranking and makes no extra calls.
5. **Previews**: for each of the top 10, find the artist on iTunes (through MusicBrainz's Apple Music link, or else an iTunes artist search checked against the artist's MusicBrainz genres) and take that artist's most popular song with a preview, trying the Taiwan, US and Japan stores in turn. One iTunes lookup per store covers the whole list. The list doesn't wait for this: it answers with cached previews, and the page asks `/api/previews` once for all the rest, which streams each one back as it's found, nearest record first, while the Play button shows a spinner.

6. **Reasons**: once the records are on screen, Claude Haiku 5.5 writes a one-line reason for each, marked "AI", in one call per list, streamed to the page so each reason shows as soon as it's written, the record on screen first. It's told to describe the sound rather than biography and to answer null when unsure; reasons are cached per seed set and capped at 300 calls a day site-wide. Every outcome has its own line: "Finding the words…" while writing, "Similar to …" when the model had nothing it was sure of, a note when the day's AI calls are used up, and a Retry that asks again only for the records still missing when the stream fails or takes too long.

**By vibe** works differently: Claude Haiku 5.5 runs as an agent with four read-only tools over MusicBrainz and ListenBrainz (search, artist tags and listeners, similar artists, top artists for a genre) and one way to finish (`suggest_artists`). The server runs each lookup it asks for and streams every step to the page. It names artists by MusicBrainz ID and may only suggest IDs its lookups returned, so every suggestion is a real, unambiguous artist; anything else goes back to it for another try. Each run gets at most six lookups, 30 seconds and a share of a daily cap, and stops when the visitor does.

Every result is tagged with an algorithm version, and every Taste Check round with its popularity setting, so blind-test ratings can compare both.

## Measuring it: the Taste Check

Recommendations are easy to show and hard to prove, so the site measures itself.

1. **A fair opponent**: each round mixes one or two recommended songs with popular songs from the seeds' most common genre on MusicBrainz's curated genre list (its most-listened artists cached for 30 days), so recommendations can't win just by being the right style. Random picks never include a seed or recommended artist, or the same song twice.
2. **Blind**: names and covers stay hidden until you've rated all three; which songs were recommended never leaves the server before that.
3. **One visitor, one vote**: each visitor's own difference (recommended average − random average) is computed first and then averaged across visitors, so one person playing twenty rounds counts once.
4. **Honest uncertainty**: a 95% confidence interval (Student's t) decides what the page says. Until it excludes zero, it says there's no clear difference yet.

Live numbers: the [results page](https://musicrecs.ellenchen.dev/stats) (or [`/api/stats`](https://musicrecs.ellenchen.dev/api/stats) as JSON), per algorithm version and per popularity setting. Known limit: clearing cookies makes a new visitor, so the count is an upper bound on real people.

### Results (algorithm v2, 2026-11-18)

| Listeners | Ratings | Picked for you | Random pick | Difference | 95% CI |
|---:|---:|---:|---:|---:|---:|
| 32 | 102 | 3.88 / 5 | 2.86 / 5 | **+1.02** | +0.36 to +1.68 |

Balanced rounds only; the [results page](https://musicrecs.ellenchen.dev/stats) has the live numbers.

Recommended songs scored about one point higher on a five-point scale, and the whole confidence interval is above zero, so the gap isn't noise. Caveats: most players found the site through me, so they aren't a random sample, and nothing checks that a song was actually heard before it was rated.

## The API

The pages talk to a JSON API in the same Nuxt project: [Nitro](https://nitro.build/), whose router (h3) plays the role Express plays in a Node app. It's documented as OpenAPI 3.2 at [`/openapi.json`](https://musicrecs.ellenchen.dev/openapi.json), generated from the same zod schemas that validate the requests (CI fails if the file is out of date).

| Method | Path | What it does |
|---|---|---|
| GET | `/api/artists/known`, `/api/artists/search` | Type-ahead: cached artists first, then MusicBrainz |
| GET | `/api/recommendations` | Ten similar artists, each with a song |
| GET | `/api/previews`, `/api/reasons` | Server-Sent Events: the missing previews, and the AI reasons, as each is ready |
| POST | `/api/describe` | Server-Sent Events: the "By vibe" agent's steps and its suggestions |
| POST | `/api/blind-tests`, `/api/blind-tests/{id}/ratings` | Start a Taste Check round; rate it once and see which songs were picked |
| GET | `/api/stats` | Taste Check results over all visitors |
| GET | `/api/collection` | The visitor's saved songs |
| PUT / DELETE | `/api/collection/songs/{artistMbid}` | Save or remove that artist's song: a toggle, idempotent both ways |
| GET | `/api/trending` | The songs saved most, over all visitors |

Each request passes through the same layers, each with one job:

```
route        server/api/           same-origin check (CSRF), rate limit, validate with the contract,
                                   read the visitor cookie, map service errors to HTTP status codes
contract     server/contracts/     zod schemas for requests and responses; the OpenAPI document reads them
service      server/services/      the rules, in transactions; knows nothing about HTTP
cache        server/cache/         read-through cache of MusicBrainz, ListenBrainz and iTunes data
database     server/db/            Drizzle schema and migrations, Postgres
```

For example, `PUT /api/collection/songs/{artistMbid}`: the route refuses another site's request (403), counts the request against the address's limit (429 past 60 a minute), checks the ID is a UUID (400), and creates the anonymous visitor cookie if there isn't one. The service then copies the song from the server's own cache, so a client can't make up titles or links that other visitors see in the top saves. In one transaction it locks the visitor's collection row, returns the list unchanged if the song is already there (so a retry or double click is harmless), refuses a 21st song (409), and appends it. Routes never query the database themselves.

Errors share one documented shape (`{ statusCode, statusMessage }`), checked by the API tests.

## Data

Postgres 17 holds everything: the cache of outside data, rate-limit counters, Taste Check rounds and ratings, and saved songs. The schema is in [`server/db/schema.ts`](server/db/schema.ts); its 21 migrations are generated by drizzle-kit, never written by hand.

- **Rules in the database, not only in code**: one collection per visitor (unique `visitor_id`), at most 20 songs (`check (position between 0 and 19)` with a unique position), no song twice (the primary key `(collection_id, itunes_id)`). Two simultaneous saves can't both slip past a "count, then insert" check, because there isn't one to slip past.
- **Concurrency**: a save or removal locks its collection row (`for update`) for the length of its transaction; rating a Taste Check round claims it with `update … where rated_at is null`, so of two ratings sent at once exactly one counts. Both are tested by sending the requests at the same time.
- **Indexes, measured**: [`pnpm db:explain-collections`](scripts/explain-collections.ts) fills a database with a million saved songs and prints each query's `EXPLAIN ANALYZE` with and without its index. One collection's songs: 0.3 ms with the primary key, 64 ms without. The top saves count every save on each request (the CDN keeps the answer for a minute): an index on `(itunes_id, added_at)` lets Postgres count in song order from the index alone, about 175–215 ms at a million saves against about 425 ms without it.
- **SQL, and nothing else**: the data is relational and needs transactions, so a document store would have been a feature looking for a problem. Redis (as the job queue) and a NestJS worker that warmed the cache were built, measured and removed: an idle worker sent about 24 million Redis commands a month and kept the serverless database awake, while refreshing the cache when a request reads it did the same job. The reasoning is in [`docs/ai-log.md`](docs/ai-log.md).

## Testing

Written test first. 702 Vitest tests and 40 Playwright tests, in five layers, each proving something the one below can't:

| Layer | Count | Runs against | Proves |
|---|---:|---|---|
| Unit | 257 | Pure functions in Node | The algorithm, the statistics, rate-limit maths, parsing every outside API's recorded responses |
| Database | 184 | A real Postgres (`music_test`) | Services and caches: transactions, constraints, the queries themselves |
| Components | 261 | Vue in happy-dom | Pages and components: what's shown, keyboard focus, the optimistic Save |
| API | 31 | HTTP to the production build | Status codes, cookies, CSRF, rate limits, and that every answer matches its OpenAPI contract |
| End-to-end | 9 | Chromium on the production build | The main flows: pick an artist and play a preview, Explore, the Taste Check, save and remove a song, a full collection on a touch phone |

The API and end-to-end tests share one build and a database seeded from recorded fixtures; the outside APIs are pointed at a closed port, so nothing leaves the machine. A smoke test then times the live site after each deploy and weekly, on desktop and a throttled phone, against Core Web Vitals and Nielsen's response-time limits.

A new test that passes at once may pass for the wrong reason, so the guards behind the API tests were each removed once to see their test fail ([`docs/concepts.md`](docs/concepts.md) §34).

## Stack and why

| Area | Choice | Why |
|---|---|---|
| Framework | **Nuxt 4** (Vue 3, strict TypeScript) | Pages and API in one project, with server rendering. A separate SPA + API would be closer to many company setups, but too much for a one-week MVP |
| State | **Pinia**, **VueUse** | Seeds in a small store synced to localStorage (with an SSR-safe hydration fix) |
| Styling | **Tailwind CSS v4** | Design tokens in one `@theme` block; custom `short` / `tall` / `wide` variants keep responsive rules from competing, with no `!important` |
| Motion | **Motion for Vue** (`motion-v`) | Springs, layout animations and enter/exit transitions that CSS transitions can't do, plus a View Transition that morphs the turntable between pages |
| API | **Nitro** (h3) + **zod**, OpenAPI 3.2 | Routes in the same project as the pages; one zod schema per request and response validates it and documents it |
| Database | **Postgres 17** + **Drizzle ORM** | The cache of outside data, rate limits, Taste Check ratings and saved songs, with migrations from drizzle-kit. Docker locally, Neon in production |
| Validation | **zod** | Every external API response and every request is validated and reshaped at the boundary, so bad data never reaches the algorithm |
| Data | **MusicBrainz**, **ListenBrainz**, **iTunes Search API** | Free, no keys and no user sign-in. Last.fm was the first source until it put its API behind a paid plan (December 2026). Spotify was ruled out: its development mode allows only a few users. Deezer was ruled out: its terms forbid local copies and use with AI |
| Tests | **Vitest** + `@nuxt/test-utils`, **Playwright** | Vitest for functions, database code and components; Playwright for plain HTTP against the built API and for the browser ([Testing](#testing)) |
| Hosting | **Vercel** + **Neon** | Serverless deploys with a managed Postgres |

## Engineering notes

- **Show the list, then fill it in**: an uncached recommendation used to take 4–5 s because every preview was looked up before answering. Now the records appear in about 2 s (1.1 s of it the turntable animation) and each preview follows on its own.
- **Caching that won't lie**: "iTunes has no preview" is cached (so we don't ask again for 30 days); "iTunes is down" is not (so the preview comes back when it recovers).
- **Rate limiting**: fixed one-minute windows counted atomically in Postgres (one `insert … on conflict do update`), because serverless instances don't share memory. A request that needs no database, such as reading the saved songs without a cookie, isn't counted, so a first visit doesn't wake the database. IPv6 clients are grouped by /64, `x-forwarded-for` is trusted only behind Vercel's proxy, and only a salted hash of the IP is stored.
- **Protecting upstream APIs**: MusicBrainz allows about one request a second for the whole site, so calls are batched (one request for every stale artist), there's a site-wide per-minute budget for each API, each visitor gets a quarter of the MusicBrainz budget so no one can lock others out, and a circuit breaker backs off iTunes for five minutes when it starts throttling.
- **Security**: in production, a Content Security Policy, `frame-ancestors 'none'` against clickjacking, `nosniff`, a referrer policy and HSTS. Media URLs from iTunes must be https. Every write (the Taste Check, saving and removing) refuses other origins (CSRF); a round can be rated once, and another visitor's round answers 404.
- **Privacy**: no accounts and no personal data. Your chosen artists are stored only in your browser. The Taste Check and saved songs use an anonymous random ID in an `httpOnly` cookie, set the first time you rate or save; the server keeps salted IP hashes for rate limiting and deletes them after about an hour.

## How I built it

I built this with [Claude Code](https://claude.com/claude-code) as a pair programmer, and I want to be clear about who did what.

- **Claude Code** wrote most of the code and tests, always test first, and explained each new concept with frontend analogies ([`docs/concepts.md`](docs/concepts.md)).
- **I** decided what to build and how it should feel: a recommender I'd use myself, a visual direction drawn from a reference illustration (after rejecting a first neon look as too childish), and which of Claude's proposals to take at each step. I checked every change in the browser and pushed back when something felt wrong. Some examples:
  - When the smoke test failed on a slow phone, I asked for the root cause instead of looser budgets; covers moved to WebP and the time from Play to sound dropped from 4.0 s to 1.3 s.
  - I tried a link to the results on the home page, saw it pull attention from the one action there, and moved it to the Taste Check.
  - I noticed the results page was a dead end and had it lead back to your own recommendations.
- Three core functions started as small exercises for me, from a failing test plus hints ([`docs/exercises/`](docs/exercises/)).

Every decision is logged in [`docs/ai-log.md`](docs/ai-log.md), with Claude's suggestion next to what I settled on, including the ones tried and reverted. The full spec is [`SPEC.md`](SPEC.md).

## Running it locally

Requirements: Node 24, pnpm and Docker. MusicBrainz, ListenBrainz and iTunes need no keys.

```bash
cp .env.example .env
```

Generate a salt for `RATE_LIMIT_SALT`. `ANTHROPIC_API_KEY` is optional: without it the AI reasons are off and records show "Similar to …".

```bash
openssl rand -hex 32
```

Then:

```bash
pnpm install
```

```bash
pnpm db:up
```

```bash
pnpm db:migrate
```

```bash
pnpm dev
```

Open http://localhost:3000.

| Command | Purpose |
|---|---|
| `pnpm test` | All Vitest tests (needs `pnpm db:up` for the database tests) |
| `pnpm test:e2e` | Build, then run the Playwright tests, API and browser (needs `pnpm db:up`; once: `pnpm exec playwright install chromium`) |
| `pnpm test:api` | Only the API tests: plain HTTP against the same build |
| `pnpm openapi` | Regenerate `public/openapi.json` after changing a contract |
| `pnpm db:explain-collections` | Fill a benchmark database with a million saved songs and print each query's plan with and without its index |
| `pnpm test:smoke` | Times each step on the live site (desktop and a throttled phone) against budgets from Core Web Vitals and Nielsen's response-time limits. Also runs in GitHub Actions after each production deploy and weekly |
| `pnpm typecheck` / `pnpm lint` | Type check and lint |
| `pnpm db:studio` | Browse the cached data in Drizzle Studio |
| `pnpm record:musicbrainz` / `pnpm record:listenbrainz` / `pnpm record:itunes` | Re-record API fixtures from the real APIs |
| `pnpm record:genres` | Re-record MusicBrainz's genre list, where the Taste Check's genres come from |
| `pnpm record:reasons` | Ask Claude for real reasons to check the prompt, and re-record its fixture (needs `ANTHROPIC_API_KEY`; costs a fraction of a cent) |

## Project structure

```
app/                 Vue pages, components, composables and stores
  pages/             index (pick artists), recommendations (the crate), taste-check (the blind test),
                     stats (results), collection (saved songs), trending (top saves)
  components/        RecordCrate, SaveHeart, SeedInput, SunTurntable, VinylRecord
  stores/            Seeds, and the saved songs with their optimistic Save
server/
  api/               HTTP routes: CSRF, rate limiting, validation, error mapping
  contracts/         zod schemas for each route's request and response
  openapi/           The OpenAPI document, built from the contracts
  services/          The rules: recommendations, Taste Check, saved songs, top saves, rate limits
  cache/             Read-through cache over Postgres for MusicBrainz, ListenBrainz and iTunes data
  utils/recommend/   The recommendation algorithm (pure functions)
  musicbrainz/, listenbrainz/, itunes/
                     API clients with zod schemas and recorded fixtures
  db/                Drizzle schema and generated migrations
shared/              Types and helpers used by both sides
scripts/             Fixture recorders and the index benchmark
tests/
  api/               HTTP tests against the production build
  e2e/               Browser tests against the production build
  smoke/             Timed checks of the live site
docs/                Decision log, concept notes, exercises
```

## What's next

- **More eval data**: keep the results table current as more people play, and compare v3 (MusicBrainz and ListenBrainz) with v2 (Last.fm) once v3 has enough rounds.
- **Top saves at scale**: counting every save on each request is fine at today's size and measured at a million saves; past about 100 ms on real data, keep a running count per song instead.

## Credits

Artist data from [MusicBrainz](https://musicbrainz.org/) and listening data from [ListenBrainz](https://listenbrainz.org/), both by the MetaBrainz Foundation. Previews and covers from the [iTunes Search API](https://performance-partners.apple.com/search-api). Non-commercial use. Results for algorithm v2 were measured on [Last.fm](https://www.last.fm/) data.

The code is under the [MIT License](LICENSE); the music data, previews and covers belong to their owners and aren't covered by it.
