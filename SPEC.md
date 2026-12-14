# Music Recs spec

Anyone can name a few artists they like, or describe a vibe, and get song recommendations with previews and reasons, and a blind test measures whether the recommendations really beat random picks.

Decisions already made are in `docs/ai-log.md`. When the spec and a decision disagree, the decision wins.

## Goals

**What the portfolio should show**: interaction design in a Vue 3 frontend, a recommendation algorithm, cost control for a public service, and a measurable eval.

**Out of scope**: accounts, social features, playlist sharing, exporting to Spotify (Spotify's API development mode allows only 5 users), and a mobile app. Uploading a Spotify export comes after the MVP.

## Stack

| Layer | Choice |
|---|---|
| Framework | Nuxt 4 (Vue 3 + strict TypeScript); pages in `app/pages/`, API in `server/api/` |
| State | Pinia |
| Data fetching | Nuxt's built-in `useFetch` / `useAsyncData` |
| Styling | Tailwind CSS |
| Utilities | VueUse |
| Database | Postgres 17 + Drizzle ORM; Docker locally, Neon in production |
| Background work | None. MusicBrainz and ListenBrainz data is a read-through cache: a stale or incomplete artist is refreshed by the next request that reads it, within the site-wide budgets. A NestJS worker with a queue (Redis, then Postgres) existed until 2026-12-10 (see `docs/ai-log.md`) |
| Validation | zod for API input, external API responses and LLM output |
| LLM | Claude Haiku 5.5 with structured output, only for writing reasons |
| External data | MusicBrainz (artist search with disambiguation, MBIDs, tags, genre list, Apple Music links), ListenBrainz (similar artists, listener counts) and iTunes Search API (songs, previews, covers); none needs a key or user sign-in. Last.fm until December 2026, when its API went behind a paid plan |
| Tests | Vitest + `@nuxt/test-utils`; Playwright for the main flows |
| Deployment | Vercel + Neon |
| CI | GitHub Actions: typecheck, lint, tests, E2E; a smoke test against the live site after each deploy and weekly |

## User flow

1. Open the home page (`/`), enter 1–3 artists you like (with autocomplete) and press Recommend. Or switch to "By vibe", describe what you're in the mood for and press Find artists: `/describe` shows each lookup the AI makes, then suggests 1–3 artists, which you can change before pressing Recommend.
2. The recommendations page (`/recommendations?seed=…&mbid=…`, one screen, no scrolling) shows 10 records: cover, title, a 30-second preview and a one-line reason.
3. "Explore from here" on a record digs one level deeper (the URL gains `&explore=…`), up to 3 levels. The breadcrumb `Home › seeds › Pond` goes back to any level, the browser's Back button works too, and Home returns with the seeds for editing.
4. A popularity setting (Obscure / Balanced / Mainstream, `&popularity=…`) re-ranks the recommendations; Explore and the Taste Check keep the setting.
5. The Taste Check (`/taste-check`, linked from the recommendations page as "Fit your taste? →"): a blind test. Listen to 3 songs, rate each 1–5, then see which ones were picked for you.
6. The results page (`/stats`, linked after a round): everyone's ratings for the current algorithm version, then per popularity setting and per version.

## Features

**[Required]** is a must for the MVP; **[Deferrable]** gets cut first if time runs out.

### 1. Seed artists [Required]

- Autocomplete shows artists already in `mb_artists` at once, then MusicBrainz's search (debounced on the client, cached a day on the server), each with its disambiguation line. Enter takes the top suggestion, so every seed has an MBID.
- Chosen artists live in Pinia, synced to localStorage.

### 2. Recommendations [Required]

The algorithm lives in `server/utils/recommend/` as pure functions:

1. Get ListenBrainz's similar artists for each seed (MBIDs; scores scaled so each list's best is 1).
2. Merge candidates: similar to more seeds and more similar scores higher.
3. Exclude the seeds themselves (and, when exploring, artists shown on earlier levels).
4. Popularity (only off Balanced): look up ListenBrainz listener counts for the 30 most similar candidates and re-rank them by similarity rank plus popularity rank, weighted double; Balanced is the plain ranking and makes no extra calls.
5. Find each artist on iTunes (MusicBrainz's Apple Music link, else an iTunes artist search checked against its MusicBrainz genres) and take its most popular song with a preview and cover (trying the Taiwan, US and Japan stores in order). Without a preview, show "No preview" and no play button.

Every result is tagged with an `algo_version`.

### 3. Recommendation reasons [Deferrable: falls back to "Similar to A and B"]

- One LLM call writes the reasons for all 10 cards, streamed to the page: each reason shows as soon as it's written, the record on screen first.
- Cached by seed set + recommended artist, each reason as soon as it arrives.
- A daily site-wide call limit; past it, records show "Similar to …" with a note that the AI is resting.
- Every state is visible: "Finding the words…" while writing; "Similar to …" when the model had nothing it was sure of; "Couldn't find the words" or "Taking too long" with a Retry that asks only about the records still missing.

### 4. Explore from here [Required]

(Replaces the original feedback feature, where liking or disliking re-sorted the list: users couldn't follow the scoring behind it. See `docs/ai-log.md`.)

- Every record has "Explore from here →": that artist becomes the only seed for the next level.
- The next level excludes the original seeds and every record shown on earlier levels, so each level shows new artists.
- Up to 3 levels; at the deepest level Explore is hidden. The breadcrumb goes back to any level without refetching, on the record that was being viewed.
- When there are no new artists, stay on the current level and say so.

### 5. Taste Check (blind test) [Required]

- Each round has 3 songs: 1–2 from the recommendations, the rest a control group.
- Control group: random popular songs from the seeds' most common genre tags (same genre, so it's fair).
- Rate 1–5, then reveal which were recommended.
- Every rating is stored with the algorithm version.

### 6. Link previews

- Every page has Open Graph and Twitter card tags with absolute URLs and a 1200×630 image (`public/og-image.png`, source in `scripts/og-image.html`), so shared links show a title, description and picture.
- The recommendations page names the seeds ("Records like Tame Impala + Kokoroko"); the Taste Check asks "Do these picks fit your taste?".

### 7. Collection (practice feature for the backend)

- Each recommendation card has one Save/Saved toggle, like follow/unfollow. Saved songs go into one list per visitor, "Saved", at most 20 songs and one per artist, in the order they were saved (no reordering yet). The limits are database constraints and may be raised later.
- The client sends only the artist's MBID; the server copies the song (title, preview, cover, iTunes ID) from its own cache. An artist without a cached song can't be saved.
- Saving a saved song or removing a missing one succeeds and changes nothing. Reading never creates the visitor cookie.
- Trending (`GET /api/trending`): the 10 songs saved most of all time (so a quiet week doesn't empty the list), over all visitors, each saved by at least two visitors and still saved. One address can make at most 20 new visitors an hour: a visitor is only a cookie, so this keeps one script from posing as a crowd. The list is the same for everyone and may be a minute old (cached at the CDN). Most saves first; a tie goes to the song saved most recently.
- Pages: `/collection` lists the visitor's saved songs (play, remove; "n of 20"). `/trending` ("Top saves") lists the trending songs (play, save). There is still no site-wide nav: the recommendations header links "Saved (n) →" next to "Fit your taste? →"; the home page links "Your saved songs (n) →" under Recommend only once something is saved, and "Top saves →" at the far right of the By artist / By vibe row only once something is trending, so neither leads to an empty page.
- Save answers at once and the button shows the visitor's last click while the write is on its way; writes go one at a time in click order. A failed save goes back to Save and says so; with a full collection an unsaved heart is disabled, and why ("Your collection is full · See it") opens in a tip under it on mouse hover, a tap, or Enter; a saved heart can still be removed.

## Anonymous identity and privacy

- A random ID is generated on the first visit and stored in a cookie.
- No email, name or any other personal data.
- Export upload (after the MVP): parsed in the browser; only aggregates go to the server.

## Cost and abuse

- External data is cached in Postgres for 30 days.
- Rate limits are stored in Postgres (Vercel is serverless, so in-memory counts are unreliable): per client per minute (10 for recommendations, 60 for autocomplete, 60 for the collection), storing only a salted hash of the IP. IPv6 clients count per /64, and `x-forwarded-for` is trusted only on Vercel. Over the limit returns 429 with `Retry-After`.
- Site-wide budgets per minute for external APIs (iTunes 20, MusicBrainz 60, ListenBrainz 60), each visitor at most 15 MusicBrainz requests a minute, and a 5-minute circuit breaker when iTunes answers 403/429. Over budget, a card's preview becomes a retryable error, search and recommendations answer 429, and an upstream failure becomes a 502.
- LLM: caching, a daily site-wide limit, and a monthly spend limit in the Anthropic console.
- External API responses keep only the fields we need and are validated with zod; preview and cover URLs must be https.

## Security

- Production responses carry a Content Security Policy, `frame-ancestors 'none'` and `X-Frame-Options: DENY` (clickjacking), `X-Content-Type-Options: nosniff`, a referrer policy, a permissions policy and HSTS.
- No HTML from data is rendered; Vue escapes all text.
- The blind test's and the collection's writes use a `SameSite=Lax`, `httpOnly` visitor cookie and refuse requests whose `Origin` isn't this site (CSRF).
- API keys and the salt are server-only; the production client bundle is checked for them.

## Data model

| Table | Contents | Status |
|---|---|---|
| `mb_artists` | Artists by MBID: name, disambiguation, tags, ListenBrainz listeners, fetch times | Built |
| `mb_artist_similar` | Each artist's ListenBrainz similar list, scores scaled 0–1 | Built |
| `mb_artist_songs` | Each artist's iTunes artist ID, song, preview URL, cover | Built |
| `mb_tag_charts` | A genre's most-listened artists, where the Taste Check's random picks come from | Built |
| `visitors` | Anonymous ID, creation time | Built |
| `rate_limits` | Per-client rate-limit counts, external API budgets and the iTunes breaker | Built |
| `reason_cache` | Cached recommendation reasons (seed set + artist + prompt version) | Built |
| `blind_tests`, `blind_test_items` | Each round (visitor, seeds, algorithm version, popularity setting, control genre) and its three songs (which were recommended, ratings) | Built |
| `collections`, `collection_items` | A visitor's one list, and its songs (a copy of the cached song, position 0–19, when added) | Built |

## API (draft)

Every route is described in OpenAPI 3.2 at `/openapi.json` (`public/openapi.json`, built from the zod schemas in `server/contracts/`).

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/artists/search?q=` | Autocomplete |
| GET | `/api/recommendations?seed=&exclude=&popularity=` (MBIDs) | Seeds (plus artists to exclude when exploring, and the popularity setting) → recommendations, with previews only if already cached (others `pending`) |
| GET | `/api/previews?artist=&artist=` (MBIDs) | The tracks and previews of a page's cards left `pending`, in one request, as Server-Sent Events: `preview` per artist as its lookup finishes (nearest record first, three at a time), then `done`. One artist for a retry |
| GET | `/api/reasons?seed=&exclude=&popularity=&first=` | LLM-written reasons for the same list (rebuilt on the server), as Server-Sent Events: `reason` per record (cached first, `null` where there's none), then `done` or `stopped` with why (`off`, `limit`, `failed`, `timeout`). `first` is the record on screen, written first |
| POST | `/api/describe` | `{ description }` → Server-Sent Events from the taste agent: `step` as each MusicBrainz or ListenBrainz lookup starts and ends, then `suggestion` with 1–3 artists (name, MBID, why), and `done`; or `stopped` with why (`off`, `limit`, `failed`, `timeout`, `nothing`) |
| POST | `/api/blind-tests` | Start a round |
| POST | `/api/blind-tests/:id/ratings` | Submit ratings → reveal |
| GET | `/api/stats` | Eval numbers |
| GET | `/api/collection` | The visitor's list `{ name, songs, limit }`; empty without a cookie |
| PUT | `/api/collection/songs/:artistMbid` | Save: → the list with that artist's song; 422 when there's no cached song, 409 when the list is full |
| DELETE | `/api/collection/songs/:artistMbid` | Unsave: → the list without that artist's song |

## Eval

- **Main metric**: in the blind test, the average rating of recommended songs minus the control group's, with a confidence interval.
- Each visitor counts once (their own average), so a few heavy players don't skew the result.
- Secondary: comparisons across popularity settings and algorithm versions.
- Data from: me, friends, and interviewers trying it out.

## Schedule (one week from 2026-11-03)

| Day | Work |
|---|---|
| 1 | Nuxt skeleton, Docker Postgres, Drizzle schema, test setup, CI |
| 2 | Last.fm / iTunes clients (zod), caching; recommendation algorithm (pure functions, TDD) |
| 3 | `/api/recommendations`, home page: seed input, recommendation cards, previews |
| 4 | Explore from here, popularity slider |
| 5 | Rate limiting, deploy to Vercel + Neon; LLM reasons |
| 6 | Blind test, `/api/stats` |
| 7 | Buffer, README, play-testing |

The schedule is tight. If it slips, cut in this order: popularity slider → LLM reasons (use rule-based reasons) → Playwright.

**Status (2026-11-18)**: everything above is built and deployed, including the popularity setting, the public results page (`/stats`), streamed reasons with visible failure states, and "By vibe": a tool-using agent that finds seed artists from a description. The eval has 32 listeners (recommended +1.02 over random, 95% CI +0.36 to +1.68); live numbers are on `/stats`. Playwright covers the main flow, Explore, the Taste Check and the popularity setting in CI, and a smoke test runs against the live site after each deploy.

## Acceptance criteria

- [x] Without an account, get recommendations and hear a preview within 30 seconds (6.5 s on 2026-11-10). Superseded by per-phase budgets from Core Web Vitals and Nielsen, checked by the smoke test after each deploy and weekly. Uncached recommendations went from 4–5 s to about 2 s by showing the list before previews
- [x] Repeating a query with the same seeds calls no external API or LLM
- [x] Over the rate limit returns 429 and the page says so
- [x] A live demo works ([musicrecs.ellenchen.dev](https://musicrecs.ellenchen.dev/))
- [x] The blind test has ratings, and the README has a recommended-vs-control results table (growing past 30 visitors after the MVP)
- [x] CI passes; the README has an architecture diagram, demo link and eval results

## Risks

| Risk | Fallback |
|---|---|
| Too little ListenBrainz similarity data for obscure artists | Say "Not enough listening data yet"; later, find candidates by tag instead |
| No preview in the iTunes Taiwan store (stores localize artist names) | Try the US and Japan stores in order; otherwise show "No preview" |
| Too few blind-test players | State the sample size clearly; start with friends |
| MusicBrainz allows about 1 request a second per IP | Batch lookups, cache 30 days, site-wide and per-visitor budgets |
| iTunes rate limit (about 20 per minute) | Cache results for 30 days, including "checked, nothing found"; a site-wide budget and a circuit breaker |
| iTunes may throttle datacenter IPs (Vercel) | Check right after deploying; previews degrade to a retryable error instead of failing the page |
