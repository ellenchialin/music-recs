# AI collaboration log

Decisions settled after discussing them with Claude Code. "Claude's suggestion" is what Claude proposed; "Decision" is what I settled on.

## 2026-11-02 · The project

The previous project (a job-listing filter) stopped being interesting and wasn't a good fit to show publicly, so I switched to a new portfolio project.

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | What to build | A music or anime recommender, something I use every day | Music | I listen every day, so I can tell whether recommendations are good |
| 2 | Data source | Don't build on the Spotify API (from February 2026 development mode requires Premium, allows only a few users and disables several endpoints); use Last.fm (similar artists, tags) + Deezer (previews, covers) | Adopted | |
| 3 | Who it's for | An interactive platform anyone can use, not a personal tool | Adopted | Interviewers can try it directly |
| 4 | How others can use it without an account | Enter 3–5 favorite artists as a starting point; anonymous ID in a cookie | Adopted | |
| 5 | Interaction and eval | Like/dislike re-sorting, a popularity slider, a blind test; blind-test ratings are the eval data | Adopted | People playing it are labeling data |
| 6 | Privacy | No personal data; listening history only published as aggregates; raw exports never go in the repo | Adopted | |

## 2026-11-02 · Stack

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Frontend framework | — | Vue 3 (my call) | |
| 2 | Separate frontend and backend? | Nuxt 4 holds pages and API in one project; a split (Vite SPA + Hono) is closer to typical company setups but 20–30% more work | Nuxt 4 | The MVP has to be done in a week |
| 3 | Database and ORM | Postgres + Drizzle, reusing what I learned last time; Neon in production | Adopted | Postgres is the industry standard; ORMs are swappable but the concepts carry over |
| 4 | Where to store rate limits | Postgres: Vercel is serverless, so in-memory counts are unreliable; no extra Redis | Adopted | |

## 2026-11-03 · Way of working and schedule

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Way of working | Same as the previous project | Same, plus TDD (my call) | |
| 2 | How TDD fits with "test output isn't the main feedback" | Claude writes the tests first and explains in plain words what they check; after they pass, still look at the page or JSON. My exercises are "make the red test green", more focused than starting from scratch | Adopted | Reading test failures was hard on the last project |
| 3 | Schedule | Originally estimated two weeks | MVP in one week | |
| 4 | What to cut if a week isn't enough | In order: popularity slider → LLM reasons (use rule-based reasons) → Playwright | Adopted | |
| 5 | Project location | `~/dev/music-recs` | Adopted | |

## 2026-11-03 · Project skeleton

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | TypeScript version | Pin 5.9: TypeScript 7 just came out and typescript-eslint and vue-tsc don't support it yet | Adopted | |
| 2 | Postgres port | 5434: 5433 is taken by job-alert-triage, so both projects can run at once | Adopted | |
| 3 | How to add Tailwind | Tailwind v4's official `@tailwindcss/vite` plugin, not the `@nuxtjs/tailwindcss` module | Adopted | One less wrapper; setup is a single `@import` |
| 4 | How to split tests | Two Vitest projects: `unit` (pure functions, Node) and `nuxt` (components, happy-dom); add DB tests when the first table appears | Adopted | Pure-function tests don't need to boot Nuxt, which is much faster |
| 5 | What to use for UI motion | Motion for Vue (`motion-v`): declarative springs, `layout` reorder animations, `AnimatePresence` exit animations (CSS transitions can't do layout animations); `MotionConfig reduced-motion="user"` respects reduced motion everywhere | Adopted (I asked for a motion library) | Re-sorting after feedback and the blind-test reveal are interactions the portfolio should show |
| 6 | UI theme | — | Cyberpunk (my call) | |
| 7 | Features first or polish first | Only define design tokens now (colors, fonts, glow) and apply them to the skeleton; effects like glitches and scanlines wait for day 7. With tokens set, components written on days 3–6 are on-theme from the start, and polish only means adjusting tokens and adding effects | Adopted | |
| 8 | Where the theme colors come from | From the Edgerunners key art I provided: purple-black `#120c24`, cyan `#11c4e9`, red `#fc1636`, acid yellow `#ffe428`, orange, lavender; shapes with cut corners, diagonal stripes and bevels; italic Chakra Petch. Only the mood, no logo or characters | Adopted | |

## 2026-11-03 · Last.fm client

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | How to detect errors | Check the body's `error` field, not just the HTTP status: an unknown artist returns HTTP 200 + `{ error: 6 }` | Adopted | Found while recording fixtures |
| 2 | Where covers come from | Last.fm's artist images are all the same placeholder; take covers from the preview source (see iTunes below) | Adopted | |
| 3 | Test data | Record real responses with `pnpm record:lastfm`; fetch is injected, so tests never hit the network | Adopted | |

## 2026-11-03 · Preview source: iTunes instead of Deezer

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Which API for previews and covers | Use the iTunes Search API, not Deezer. Deezer isn't available in Taiwan (`/infos` returns `open: false`): searches return empty arrays and preview URLs are empty strings, so there are no previews locally and no real fixtures to record | Adopted | iTunes works in Taiwan, needs no key, and its preview URLs don't expire (so the spec's "cache only the Deezer ID" concern goes away and `tracks` can store URLs directly) |
| 2 | Which store to query | Default `country=TW`, configurable in the client | Adopted | Users are in Taiwan; a US deployment still queries the Taiwan store |
| 3 | Cover size | Replace `100x100bb` in the URL with `600x600bb` | Adopted | The API only lists up to 100px |

The cost: iTunes' rate limit is stricter than Deezer's (officially about 20 a minute), so caching matters more.

Why not just Last.fm: `track.getInfo` has **no previews** (`streamable` is `0` and there's no audio URL in the response). It does have covers: only the artist images are placeholders, and `track.getInfo`'s album art is real (Creep returns the original Pablo Honey at 300px). Previews need iTunes anyway and the same response includes a cover, so covers come from iTunes too. Last.fm's album art could be a fallback when iTunes finds no song (one more API call; not done for now).

## 2026-11-03 · pickTrack (exercise 2)

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | The wanted title has a version (`Creep (Acoustic)`) but iTunes only has the original | Return `null`; don't fall back to the original | Adopted | Recommending the acoustic version and then playing the original would feel wrong; one less tier makes behavior predictable |

## 2026-11-03 · Last.fm cache

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | How to store similar artists | A new `artist_similar` table (artist id + name + match) that does **not** reference `artists`. Listener counts and tags for the similar side are fetched only when needed | Adopted | Referencing `artists` would require one `getInfo` call for each of 50 similar artists first |
| 2 | Freshness of the similar list | Track `artists.similar_fetched_at` separately (null = never fetched); when stale, replace the whole list in one transaction | Adopted | Artist info and the similar list are two APIs, not always fetched together |
| 3 | How many similar artists to fetch | 50 | Adopted | Still 10+ left after excluding seeds and disliked artists |
| 4 | Cache key | Last.fm's autocorrected official name | Adopted | Known limitation: input that differs from the official name (an alias, say) misses every time. Autocomplete picks the official name, so it's fine in most cases |

## 2026-11-03 · Track cache

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | How to store each artist's track | A `tracks` table keyed by normalized artist name, one track per artist, not referencing `artists` | Adopted | Recommendations are similar artists, who aren't in `artists` |
| 2 | When iTunes finds nothing | Store a row with a `null` preview (negative cache); store nothing when iTunes errors | Adopted | Rate limits; errors are temporary and shouldn't be remembered for 30 days |
| 3 | When Last.fm has no top track | Return `null` and store nothing | Adopted | Rare, and asking Last.fm again is cheap |
| 4 | When the Taiwan store has nothing | Try Taiwan → Japan → US in order, stopping at the first match | Taiwan → **US** → Japan (I changed the order) | Previews for 宇多田ヒカル's top 8 similar artists went from 3 to 7; iTunes calls went from 8 to 16, cached for 30 days |
| 5 | Is a missing preview an error? | No. Day 3's `/api/recommendations` distinguishes three cases: no store has it → the card's `preview: { status: "unavailable" }` ("No preview" plus an Apple Music search link); iTunes errors temporarily → `preview: { status: "error" }`, not cached (shows retry); a seed isn't found (Last.fm error 6) → 404 with similar artists from `artist.search`, and the page suggests another search | Adopted (I asked for the page to show errors and suggestions) | A card without a preview is still a successful recommendation; each card catches its own iTunes error so one card can't break the list |

**Data issues (to handle when writing the algorithm; no decision needed yet)**

- Similar artists include aliases of the same person: 宇多田ヒカル's #1 is `Utada` (match 1).
- Tag spellings vary: `j-pop` and `JPop` both appear; normalize tags before picking control songs for the blind test.
- Search returns misspelled duplicates: `radıohead` (dotless ı) has 117 listeners; autocomplete may need a listener threshold.
- iTunes' first result often isn't the original: for "Radiohead Creep" the first hit is the acoustic version (the original isn't in the Taiwan store), followed by TLC's song of the same name. Picking needs a pure function: right artist, original title first, other versions only if there's no original.
- The iTunes Taiwan store spells artists differently from Last.fm: `宇多田ヒカル` vs `Hikaru Utada`. Artist matching can't be plain string comparison.
- Low preview hit rate: only 3 of 宇多田ヒカル's top 8 similar artists got a preview. Almost always because stores localize artist names: in the Taiwan store BoA → `寶兒`, Crystal Kay → `克莉絲朵凱兒`, Perfume's 「エレクトロ・ワールド」 → `Electro World`; in the Japan store Radiohead → `レディオヘッド`. No single store matches everyone, and 安室奈美恵 only has covers in all three stores. Handled with store fallback (see "Track cache" #4); only 安室奈美恵 still has no match.

## 2026-11-03 · Theme redesign: retro-modern futuristic

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | The neon cyberpunk look is too childish | — | Retro-modern futuristic, based on the illustration I provided (my call) | |
| 2 | Colors | From the illustration: pink `#f8527e` as the page background, navy `#131f39` as ink (text, thick lines, dark panels), teal `#1ec8bc` for primary actions and the sun; slate `#43797c`, plum `#533852` and coral `#d6665c` as small accents | Adopted | Ink on pink is about 5:1 contrast, readable for body text |
| 3 | Shapes | Drop glows, diagonal stripes, bevels, cut corners and monospace; use flat fills and thick ink lines, with the sun as the only circle | Adopted | Glows and bevels were the main source of the childish feel; the illustration itself is flat fills with outlines |
| 4 | Fonts | Headings from italic Chakra Petch → wide Archivo (`font-stretch: 125%`); body stays Noto Sans TC | Adopted | Italic sci-fi fonts look like a game UI; a wide sans looks like a retro poster |

## 2026-11-04 · Recommendation algorithm

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | The algorithm's input | Plain objects (`types.ts`: seed + similar list + weight), no database or API access; `/api/recommendations` loads the data from the cache | Adopted | Pure functions are easy to test; the spec requires it |
| 2 | Scoring | Sum `weight × match` across seeds; every seed's weight is 1 for now, with seeds added by "like" weighted lower later | Adopted | Similar to more seeds and more similar scores higher (spec) |
| 3 | Ties | Sort by `nameNorm` | Adopted | The same input gives the same order every time, so the blind test is reproducible |
| 4 | Excluding aliases | Same normalized name or same MBID counts as the same artist; artists without an MBID aren't compared by it | Adopted | Known limitation: `Utada` has no MBID on Last.fm, so it still gets recommended to 宇多田ヒカル fans. Could later be excluded by "dislike" or a small manual alias list |
| 5 | Excluding the seeds | `recommend()` adds the seeds (name + `seedMbid`) to the exclusion list itself instead of relying on the caller | Adopted | With Radiohead and Thom Yorke as seeds, each is in the other's list |
| 6 | Exclude first or take the top 10 first | Exclude first, so later candidates fill the spots | Adopted | Taking first then excluding leaves fewer than 10 |
| 7 | Version | `ALGO_VERSION = "v1"`, bumped whenever the rules change | Adopted | Blind-test ratings are stored with the version, so versions can be compared |

**What v1 showed with real data**

- Trying v1 with real data (seeds 宇多田ヒカル and 椎名林檎) showed three problems, left for v2:
  - **One seed's list drowns out another's**: 8 of the top 10 came from 宇多田ヒカル alone. Options: normalize each seed's scores separately, or guarantee each seed some spots.
  - **Collaboration credits**: `椎名林檎×斎藤ネコ` is the seed's own collaboration; a name containing a seed's name should be excluded.
  - **Bands and members**: `東京事変` is 椎名林檎's band, and both seeds recommend it, so it ranks first. Whether that's a duplicate is still undecided.

## 2026-11-04 · /api/recommendations

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | GET or POST | `GET /api/recommendations?seed=A&seed=B`, responding `{ algoVersion, seeds, recommendations }` | Adopted | Read-only; URLs can be shared and tested with curl |
| 2 | How many seeds | The API accepts 1–5; the spec's "at least 3" is enforced by the page | Adopted (later changed to 1–3; see "Number of seeds") | Testing with one seed is easier during development |
| 3 | Concurrent external API calls | At most 3 (`mapLimit`) | Adopted | Last.fm allows about 5 a second, iTunes about 20 a minute |
| 4 | Suggestions when a seed isn't found | Top 5 from `artist.search` with at least 1,000 listeners | Adopted | Filters out misspelled duplicates like radıohead |
| 5 | Last.fm down | 502, without passing on the original message | Adopted | |
| 6 | Artists for testing | Use Western artists for real-data trials from now on (Tame Impala, Justin Bieber, Kokoroko…) | Adopted (my call) | |

**Trying it with real data (Tame Impala, Justin Bieber, Kokoroko)**

- First request 6.4 seconds, second 0.03 seconds (all from cache); 8 of 10 cards had previews.
- Last.fm's autocorrect fixes small typos itself (`Tame Impalla` → Tame Impala); what it can't fix (`Kokoroco`) returns 404 with suggestions Kokoroko and LocoRoco.
- **One seed drowning out others again**: 5 from Kokoroko, 4 from Justin Bieber, and only Pond from Tame Impala. Every seed's #1 is close to 1, so whichever seed's list is denser at the top takes more spots. Top priority for v2.
- The 400 error message is zod's raw JSON; the page shouldn't show it directly.

## 2026-11-04 · Algorithm v2: seed balance

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | One seed drowning out the others | Score by rank: rank `rank` gets `weight / (5 + rank)`, summed (Reciprocal Rank Fusion); `ALGO_VERSION` becomes `v2` | Adopted (I asked to fix this first) | Every seed's #1 counts the same, so results alternate between seeds; artists recommended by several seeds still rank high |
| 2 | Value of `RANK_K` | 5: #5 for two seeds beats #1 for one; #10 for two lands between #2 and #3 | Adopted | Too small (1) makes rank gaps huge; too large (60, a common default) lets shared recommendations dominate |

Same seeds (Tame Impala, Justin Bieber, Kokoroko):

| | Kokoroko | Justin Bieber | Tame Impala | With preview |
|---|---|---|---|---|
| v1 | 5 | 4 | 1 | 8 / 10 |
| v2 | 3 | 4 | 3 | 9 / 10 |

The cost: the size of `match` is lost, so a seed with a weak list overall gets as many spots as any other.

## 2026-11-04 · Home page: seed input and recommendation cards

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Server-side cache for autocomplete | `GET /api/artists/search?q=` with Nitro's `defineCachedEventHandler` for a day, keyed by the normalized query | Adopted | No table needed for search. Known limitation: on Vercel the cache lives in each serverless instance's memory, so the hit rate is lower |
| 2 | When autocomplete finds nothing | Enter still adds the typed text | Adopted | Last.fm search is fuzzy ("kokoro" doesn't find Kokoroko); the recommendations API autocorrects and returns 404 with suggestions if it can't |
| 3 | Where chosen seeds go | On the sun, like the stickers on the gear in the illustration; on phones the order is title → input → seeds → button | Adopted | Gives the theme's only circle a real job; on phones the seeds are visible right after adding them |
| 4 | Where the normalization function lives | Moved from `server/utils/` to `shared/utils/` so the page uses the same rules for duplicates | Adopted | Server and client agree on what "the same artist" means |
| 5 | Cards without a preview | "No preview · Find it on Apple Music", linking to `music.apple.com/tw/search` | Adopted | Matches "Track cache" #5's unavailable state |
| 6 | Animations in component tests | Set `MotionGlobalConfig.skipAnimations = true` in `tests/setup/nuxt-setup.ts` | Adopted | happy-dom throws AbortError when cancelling animations; tests only check behavior |

**A bug found in the browser**: seeds disappeared on reload. The cause was SSR: the server has no localStorage, and Pinia sent the empty state to the browser, overwriting localStorage. Fixed with `skipHydrate` + `initOnMounted`, with a test that reproduces it (`docs/concepts.md` section 10).

## 2026-11-04 · Home page responsiveness and empty state

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Search box debounce | Already there (250ms); typing "tame impala" (11 characters) quickly in the browser sent only 1 request | No change | Confirmed working (later changed to 400ms; see the next section) |
| 2 | Before any artist is picked | A sound-wave animation on the sun (5 bars bouncing in turn) instead of the "no artists yet" text; screen readers still read the text | Adopted (my call, with a reference image) | |
| 3 | No scrolling on the home page below 1024px | The first screen uses `h-dvh`, and the sun shrinks to the remaining space with a container query (`min(100cqw, 100cqh)`); landscape (768+ wide) switches to two columns; below 520px tall the title shrinks and the subtitle goes | Adopted (my call). Scrolling is only needed once recommendations appear | Verified at 375×667, 390×844, 768×1024, 1023×768 and 812×375: exactly one screen each |
| 4 | Autocomplete shows "Tame İmpala" | Ignore accents and treat every kind of i as the same when checking duplicates; among lookalikes keep the one with the most listeners | Adopted | Same kind of duplicate as radıohead, but with 1,965 listeners it passes the threshold |

**A pitfall**: Nitro's cache keys drop spaces and punctuation, so "tame impala", "tame impala?" and "tameimpala" share one cache entry (`.nuxt/cache/nitro/handlers/`). After changing the suggestion rules, that folder must be cleared to see new results; in production the cache starts empty after a deploy.

## 2026-11-04 · Search request count, card layout

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Search still calls the API too often | Debounce 250ms → 400ms; remember results in the component so deleting and retyping doesn't request again | Adopted (my call, with a Network screenshot) | Normal typing often pauses more than 250ms between keys, which means a search every character or two; in the screenshot "daniel" was searched twice. Earlier tests with tool-typed input missed it because tools type too fast |
| 2 | Card covers don't fill the card | Fixed card height (128px on phones, 160px on desktop) with a square cover as tall as the card, flush left (like Spotify) | Adopted (my call) | |
| 3 | Cards in the grid have different heights | As above, fixed height; long titles, artists and "Similar to…" are truncated (full text on hover) | Adopted (my call) | The "No preview" card was taller by one line |

## 2026-11-04 · Number of seeds

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | How many seeds to pick | — | 1–3 (my call; the spec said 3–5) | More aren't needed; the client store and the API check change together, and the spec is updated |

Effects: "Similar to A and B" lists at most 3 seeds; with fewer seeds, v2's rank scores give each seed more spots (1 seed = all 10 spots).

## 2026-11-04 · Empty state becomes a turntable

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | What goes on the sun before any artist is picked | A turntable (`VinylRecord.vue`, inline SVG): an ink record with thick grooves and two sector highlights, a pink + coral label, the center hole showing teal; a paper tonearm with a thick ink outline and a coral head. The record spins once about every 4 seconds and the tonearm swings in after the record appears; nothing moves with reduced motion | Adopted (my call, replacing the sound wave) | A more concrete image of music than an equalizer; only theme tokens, keeping flat fills and thick lines |

## 2026-11-04 · Home title and centering the left column

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Center the left column vertically like the turntable | Add a `1fr` row above and below in the desktop and landscape grid so title, input and button are centered as a group | Adopted (my call) | At 1440×900 the left column's center and the sun's are both at y=448 |
| 2 | Title style | Inspired by how Neon Genesis Evangelion's title cards treat type (not its logo): Noto Serif at weight 900, width axis at 62.5%, uppercase, line height 0.8, each word stretched 1.18× taller; one line on phones, two on desktop | Try a version (my call) | The closest free Google Font to an ultra-bold, ultra-condensed serif; the `font-title` utility is only for the home title |

## 2026-11-04 · UI copy in English

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | UI language | — | All English (my call); `<html lang="en">`, listener counts abbreviated in English (4.7M listeners) | |
| 2 | English is longer than Chinese and doesn't fit on phones | Shorten: input hint "Type for suggestions, or press Enter", next to the button "Pick an artist first"; one size smaller button text on phones; card links say only "Apple Music" (`aria-label` reads the full "Find … on Apple Music") | Adopted | Still one screen with no scrolling at 375×667 |
| 3 | Cards overflow on the right on phones | Use `grid-cols-1` (`minmax(0, 1fr)`) for the list | Adopted | With a single column the track is `auto` and gets stretched by unbreakable English text inside cards; the shorter Chinese never triggered it |

## 2026-11-04 · Chosen artists become tags under the turntable

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Adding an artist replaces or covers the turntable, and the layout jumps | The turntable always spins on the sun; chosen artists are a row of tags under it, with "Your artists will appear here" when empty | Adopted (my call) | Adding or removing artists only touches the tag row |
| 2 | The sun shrinks when tags wrap | Reserve the tag row's height: two rows on phones (under 640) and in landscape, one row elsewhere; tags don't shrink (they wrap), no layout animation | Adopted | Adding the 1st to 3rd artist keeps the sun the same size: 188px at 375×667, 219px at 812×375, 512px at 1440×900 |
| 3 | On desktop the tags are far from the sun | Fix the sun area's height on desktop and center the sun and tags vertically as a group | Adopted | The tags sit 17px under the sun, and the group is level with the left column's center |

## 2026-11-04 · Tags under the input, Recommend at the bottom left

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Where the chosen-artist tags go | Move them from under the sun to between the input and the Recommend button | Adopted (my call; Claude agreed) | Reading top to bottom: type → see who was added → press Recommend; the feedback for Enter is right next to the input, and the sun becomes purely decorative, so its size stays put |
| 2 | Where the Recommend button goes | Desktop and landscape: the bottom of the left column (bottom left, near the navy ground strip), with title, input and tags centered in the left column. On phones it was already at the bottom | Adopted (my call) | |
| 3 | Very short screens don't fit | Below 520px tall: one-line title, input label for screen readers only, smaller tags | Adopted | 812×375 was 417px and scrolled; now exactly 375 |

Adding the 1st to 3rd artist: the sun stays 184px at 375×667, 441px at 768×1024, 327px at 812×375 and 512px at 1440×900; all four sizes are exactly one screen with no scrolling. On desktop the button lines up with the input's left edge (x=112), 20px above the navy ground strip.

## 2026-11-04 · Below 1024: title → turntable → input and tags → button

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Order on phones and portrait tablets | — | Title → turntable → input and chosen tags → Recommend button (my call) | The input and button sit in the lower half, within thumb reach |
| 2 | Same order in landscape (768+ wide)? | No, keep two columns | Adopted | At around 375px tall, a single column doesn't fit |
| 3 | With the input in the lower half, a list opening downward goes off screen | In one column the list opens upward (over the turntable, which is only decoration); in two columns it opens downward; the list has a max height and scrolls inside, and arrow-key selection scrolls the option into view | Adopted | At 375×667 the list used to reach 710px and made the page scrollable; now it stays inside. On desktop the max height is 18rem or 35% of the screen height (it overflowed by 4px before) |

Verified: the order is right at 375×667, 390×844 and 768×1024; adding the 1st to 3rd artist keeps the sun the same size (184, 358, 441px), and each is exactly one screen.

## 2026-11-04 · Recommendations become a record crate

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | How recommendations are shown | `RecordCrate.vue` replaces the card grid: the selected cover in the middle, the rest stacked to the sides (smaller with distance, turned inward 28°, under an increasingly dark ink layer), with a record sliding out from behind the selected one; under the cover come the artist, title and "Similar to …", then a round play button | Adopted (my call: like flipping through records, info under the cover, a round play button) | |
| 2 | How to move between records | Swipe (motion-v's `drag="x"`, changing records past 60px of offset plus velocity), click a side cover, round left/right arrows, or the arrow keys; shows "3 / 10" | Adopted | Swipe on phones, click on desktop, keyboard works too |
| 3 | Accessibility | The group is `aria-roledescription="carousel"`, each record a `slide` labeled "3 of 10: Artist"; the info under the cover is `aria-live`, so screen readers announce the new artist | Adopted | |
| 4 | Entrance | Covers start in their final positions (`initial: false`) and the group fades in with its parent | Adopted | Before, all covers stacked in the middle under dark overlays and then fanned out, which looked messy |

The old `RecommendationCard.vue` is gone. Verified: no horizontal scrolling at 1440×900 or 375×812; dragging the middle cover left with the mouse moves from record 1 to record 2.

## 2026-11-04 · Feedback replaced by Explore from here

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Like/dislike → re-sort | Tried after building it: after a like, the order changed instantly and looked like a new batch; a "Re-sort" button would require users to understand the scoring | Removed entirely (my call: users won't know about the scoring). The uncommitted feedback code, the `feedback` table and migration 0003 were deleted, and the table and migration records were removed from both local databases | |
| 2 | Without feedback, what shows off the algorithm and interaction | Three options: A. Skip to replace a record; B. dig deeper from a record; C. a familiar ↔ discover slider | B, named "Explore from here" (my choice) | Fits the record-crate idea best and demos well |
| 3 | How many levels | 5, with a disabled button and explanation at the deepest level | 3, and Explore is simply hidden at the deepest level (my call) | A disabled button is one more thing to understand; to change direction, go back along the path |
| 4 | Exclusion rule | Exclude the original seeds and every record shown on earlier levels | Adopted | Every level shows new artists |
| 5 | API | Keep `GET /api/recommendations` with an added `exclude` (up to 60); the algorithm is unchanged, still v2 | Adopted | The exclusion list is just one more input |
| 6 | Going back a level | Keep each level's result and viewed record on the client, so going back doesn't refetch | Adopted | |
| 7 | Exploring takes several seconds | The button shows "Finding more…" and is disabled | Adopted | Uncached artists took 1.8–5.2 seconds |

Verified (Tame Impala, Kokoroko → Pond → Mink Mussel Creek → Levitation Room): 4 levels of 10 records each, no repeats across levels, 32 artists excluded on level 3. The browser pane was hidden, so the level-change animation and button flow couldn't be checked visually; component and page tests cover them.

## 2026-11-04 · Recommendations move to their own page, /recommendations

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Recommendations under the home page or on their own page | Their own page, with the URL as the single source of truth: `/recommendations?seed=…&explore=…` | Adopted (I proposed splitting the page) | Home only handles input; Back, reload and shared links all work; the server can compute results up front |
| 2 | Put the Explore path in the URL? | Yes: each level deeper adds an `explore` param | Adopted | Back = up a level, and shared links include the explore position |
| 3 | Breadcrumb | One line: `Home › Tame Impala + Kokoroko › Pond › GUM` | Adopted | |
| 4 | When the URL's seeds differ from the home page's localStorage | The URL wins; Home links to `/?seed=…`, which the home page loads into the input before cleaning the URL to `/` | Adopted | People arriving from a shared link can keep editing |
| 5 | Loading state | The centered sun + turntable | Keep just the turntable, centered (my call) | |
| 6 | Timing | Now (the popularity slider moves later) | Now (my call) | The blind test will be its own page too |
| 7 | Refetch when going back a level or pressing Back? | Keep every fetched level in `useState` (keyed by seeds + path), along with each level's viewed record | Adopted | Pressing Back made 0 new requests |

**A bug found while splitting**: once the recommendations page rendered on the server it returned 500, because the preview player called `new Audio()` on creation and the server has no Audio. Now it's created on first play, with a test that reproduces the bug first. It went unnoticed before because recommendations only rendered in the browser.

## 2026-11-04 · The recommendations page is one screen too

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Should the recommendations page also not scroll? | Yes: it works like a player, swiping records won't accidentally scroll, and it matches the home page | Adopted (my call) | It was 891px tall at 375×667 and 980px at 1440×900 |
| 2 | How to make it fit | Covers scale with the remaining height (container query, max 22rem); the three info lines truncate to one line each; previous, play and next form one row `‹ ▶ ›`; the "No new artists" notice temporarily takes Explore's place | Adopted | |
| 3 | Where "3 / 10" goes | To the right of the title line | 12px at the very bottom (my call) | |
| 4 | Phones in landscape | Very short landscape screens (under 600px tall, `short-landscape`) switch to two columns, with side covers clipped at the left column's edge | Adopted | At first the check was "768+ wide and landscape", which made desktop two columns too, with side covers over the text on the right |
| 5 | The heading is cut off on phones | Font size follows screen width (`clamp(1.375rem, 6vw, 3rem)`) | Adopted | Wide Archivo at 3xl doesn't fit 375px |
| 6 | Previous/next look like the play button | Use a player's skip icons (bar + triangle) without a circle, so only Play is round | Adopted (my call, with a reference image) | |
| 7 | The navy ground strip at the bottom | Removed from both the recommendations page and the home page | Adopted (my call) | |

Verified at 375×667, 390×844, 768×1024, 812×375, 1023×768 and 1440×900: page height equals screen height and nothing scrolls sideways. Covers are 233, 243, 352, 201, 352 and 352px.

### Home → recommendations transition (2026-11-04)

With cached queries the recommendations page is fast, so the loading turntable appears for an instant and looks like an afterimage.

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | The turntable flashes past | Try C: View Transitions (`experimental.viewTransition`), with the same `view-transition-name: turntable` on both pages, so pressing Recommend moves the turntable from its home position to the center of the recommendations page | Adopted (I chose C and kept it after trying) | A: always play a "needle drop" entrance of about 0.8s; B: show only after a delay, with a minimum display time. C makes it look like the same turntable on both pages, the strongest sense of transition |
| 2 | When data comes back very fast | Arriving from home via Recommend (the `useState("needle-drop")` flag), the turntable stays at least 1.1s (about 0.55s to move plus a short spin) before the records appear; direct visits and Explore don't wait | Adopted | Without a minimum, the records replace it the moment it reaches the center, which still looks like an afterimage |
| 3 | The turntable that moved over replays its entrance (growing from small) | The recommendations turntable is in its final state at the moment of navigation (`entrance=false`); the flag is read in setup, not onMounted | Adopted | Deciding in onMounted was too late: the first render had already started the entrance |
| 4 | Unsupported browsers and reduced motion | Nuxt skips the view transition; without `startViewTransition`, the turntable plays its own entrance | Adopted | |

Verified (Chromium, 375 wide): the page changes about 0.1s after the press, the move ends at 0.7s, and the records appear at 1.3s.

## 2026-11-05 · Rate limiting

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | How to count | Fixed windows (one per minute) in `rate_limits(key, window_start, count)`, with an atomic upsert increment | Adopted | Sliding windows and token buckets are smoother, but this traffic doesn't need them |
| 2 | What the key is | IP only, stored as a salted SHA-256 (`RATE_LIMIT_SALT`); the anonymous ID only arrives on day 6, and clearing cookies gives a new one, so it can't stop abuse | Adopted | The spec originally said "anonymous ID and IP" |
| 3 | Which routes, and how many | Only routes that call external APIs: `/api/recommendations` 20 a minute, `/api/artists/search` 60 | Adopted (tune after play-testing) | |
| 4 | Old rows | Each write has a 1% chance to delete rows older than an hour | Adopted | A daily Vercel Cron cleanup is one more thing to configure |
| 5 | The autocomplete cache | Cache only the Last.fm call (`defineCachedFunction`), so every request passes the limit | Adopted | Caching the whole route skips the limit on cache hits, and concurrent requests for the same query get merged and counted once |
| 6 | SSR requests are counted as one IP | `useApiFetch` forwards the client IP in `x-forwarded-for` during SSR | Adopted | Found by testing: SSR calls the API without going over the network, so the API gets no IP and everyone shares the "unknown" bucket. Once deployed, 20 SSR page loads a minute site-wide would 429 everyone |
| 7 | What the page says | Recommendations page: "Too many requests / Wait a minute, then try again." + Try again; Explore: a one-line notice; autocomplete: "Too many searches", and Enter still adds the name | Adopted | Don't say "the data source has a problem": that's a different error |

Verified: 22 recommendation requests in a row return 429 from the 21st on, with `Retry-After` counting down to the next minute; the table holds only hashes; Try again recovers in the next minute.

## 2026-11-05 · Home layout: short windows, flex, title

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | In a desktop window that isn't full screen (e.g. 1280×600, 1024×620), the Recommend button falls off screen | `h-dvh` at every width: drop desktop's `lg:h-auto lg:min-h-dvh` and the turntable's `lg:min-h-[28rem]`; the title size also depends on height, `min(11vw, 14dvh)`; landscape gaps are `min(…, 2dvh)` | Adopted (my call) | Allowing scroll: the button would still need scrolling to reach |
| 2 | `md:landscape:` rules override `lg:` on desktop (in Tailwind's order landscape comes after lg), so desktop reserved an extra tag row and 16px more at the top | Rules meant only for landscape tablets become `md:max-lg:landscape:` | Adopted | A long-standing bug that only showed in short windows |
| 3 | Short-screen rules used `!` to beat responsive rules | No `!important`: `main.css` adds two complementary variants, `short` (height ≤ 520) and `tall` (height > 520). For properties set on both sides, responsive rules use `tall:` and short-screen rules use `short:`, so they never apply together and order doesn't matter | Adopted (my call: avoid !important) | |
| 4 | The space between the title's words disappears after a formatter splits the line ("MusicRecs") | Separate them with flex `gap` instead of a space character; the `h1` gets `aria-label="Music Recs"` for screen readers | Adopted (I asked for no space character) | A screen-reader-only space: still a space character, equally affected by line splitting |
| 5 | The home layout's grid (grid-template-areas, 1fr spacer rows) is hard to read | Use flex: one column on phones, two columns for `wide` (landscape tablets or desktops, a new custom variant). On phones the left column is `display: contents`, and `order` puts the turntable between the title and the input | Adopted (my call) | Drawing the turntable twice and hiding one: view-transition-name can't be duplicated |
| 6 | Below 768 wide the title flips between one and two lines (two lines at 650px, squeezing the sun to a dot) | No wrapping in one column, sized `min(18.5cqw, 10dvh)`: "MUSIC RECS" is 5.31 times its font size wide, so at 18.5cqw it fills 98% of the title area and always fits one line | Adopted (my call) | |
| 6b | Should the title switch between one and two lines by screen? | Always stacked in two lines (`flex-col`); in one column the size drops to `min(13cqw, 7dvh)`, on short screens `min(3rem, 8dvh)` | Adopted (my call; replaces #6's "one line in one column") | The cost: the sun gets smaller on small phones (375×667: 220 → 190px; only 37px at 320×568) |
| 7 | The home title should sit level with the recommendations breadcrumb | Same top, side and bottom padding as the recommendations page; `margin-top: calc(0.4545rem + 0.057em)` lines up the tops of both pages' capital letters (both values measured in the browser) | Adopted (my call) | Trimming the breadcrumb to cap height (`text-box`): the breadcrumb scrolls sideways, so letters taller than caps (l, Å) would be clipped |

Verified (button bottom ≤ screen height, no scrolling, one-line title in one column): 320×568, 375×667, 450×700, 642×653, 390×844, 768×1024, 812×375, 900×620, 1024×560, 1024×620, 1024×768, 1280×500, 1280×560, 1280×600, 1280×700, 1366×600, 1440×760, 1440×900, 1920×1080.

## 2026-11-06 · English docs and lean comments

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | Language of comments and docs | All English, like the UI; `CLAUDE.md` updated | Adopted (my call) | |
| 2 | How many comments | Only where needed and short: why (background, pitfalls, trade-offs), not what the code says; test names describe behavior, so most comments above tests were removed | Adopted (my call) | |

## 2026-11-09 · Security fixes before deploying

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | One uncached recommendation makes up to ~46 external calls, so many IPs together could get the Last.fm key or our server IP banned | Site-wide per-minute budgets for external calls (iTunes 20, Last.fm 200) in `rate_limits`; a 5-minute circuit breaker when iTunes answers 403/429; the per-IP recommendations limit drops from 20 to 10 | Adopted | Over budget, the wrapper throws the client's own error, so the existing handling applies with no new paths. Cost: with a cold cache the first visitors in a busy minute may see "Preview failed to load" more often |
| 2 | IPv6 address rotation bypasses the per-IP limit | Key IPv6 by its /64, IPv4 as is | Adopted | |
| 3 | `x-forwarded-for` is client-controlled outside Vercel | Trust it only when `VERCEL=1` | Adopted | Locally, SSR's internal requests share the "unknown" bucket; dev only |
| 4 | Frontend attacks (XSS, CSRF, clickjacking) | Media URLs must be https; production-only security headers: CSP, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS | Adopted (I asked to check common frontend attacks) | CSRF doesn't apply yet (read-only GETs, no cookies). `script-src 'unsafe-inline'` stays until nonces are worth a module |

Verified with a production build: all headers present on pages and APIs; 10 records, 10 covers, fonts and a 30s preview load with no CSP errors; home → Recommend works. Neither the Last.fm key nor the salt is in the client bundle. Three requests with spoofed `x-forwarded-for` locally land in one bucket.

## 2026-11-09 · Deploying to Vercel + Neon

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | Database connections on serverless | Neon's pooled URL with `max: 3`, `idle_timeout: 20` and `prepare: false` | Adopted | Every function instance opens its own pool; PgBouncer in transaction mode doesn't support prepared statements |
| 2 | Regions | Neon in Singapore (`aws-ap-southeast-1`), Vercel functions in Singapore (`sin1`) | Adopted | The first deploy ran in iad1 (USA): a cached recommendation took 3.5s because every query crossed the Pacific. In sin1 it takes 0.27–0.48s |
| 3 | Does iTunes block Vercel's IPs? | Checked live: 10 of 10 records had previews | No action | It was a listed risk |
| 4 | Does Vercel overwrite `x-forwarded-for`? | Checked live: 12 requests with different spoofed values still hit the 429 limit | Confirmed | The rate limiter trusts the header only on Vercel because of this |

Live: https://music-recs-roan.vercel.app/

## 2026-11-09 · Taste Check (blind test) and /api/stats

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | Where control songs come from | Top artists of the seeds' most common Last.fm tag (`tag.getTopArtists`), excluding seeds and recommended artists; generic tags like "seen live" are skipped and spellings merged | Adopted | Same genre is fair. The real "psychedelic" chart lists Tame Impala first, so excluding seeds matters |
| 2 | Round shape | 3 songs, 1–2 recommended, shuffled; names and covers hidden until rated | Adopted | |
| 3 | When a round is created | Only when the visitor presses Start | Adopted | A crawler opening the page shouldn't create rounds |
| 4 | Eval method | Per-visitor difference (recommended − control), averaged across visitors, with a Student's t 95% CI | Adopted | Pooling all ratings would let heavy players dominate |
| 5 | Anonymous ID and CSRF | `visitor_id` cookie (random UUID, `httpOnly`, `SameSite=Lax`, `Secure` outside dev); POSTs must come from this site's Origin | Adopted | First routes that write with a cookie |
| 6 | Rating twice | One conditional update claims the round; a second rating gets 409 | Adopted | |
| 7 | Revealing names | First tried `AnimatePresence mode="wait"` to swap "Song 1" for the name; mixing a plain element with a motion one crashed Vue (`subTree` of null). The name is now a `motion.p` that animates in when it mounts | Adopted | Found in the browser |
| 8 | Link from the recommendations page | "Fit your taste? →" in the breadcrumb row, so the heading keeps its width on phones | Adopted (I chose the copy) | "Blind test" names the feature, not why to click. The test measures recommendations rather than changing them, so the copy asks the visitor's question instead of promising better picks. Next to the heading the link truncated "Recommended for you" at 375px |
| 11 | "Songs picked for them score 1 points higher (out of 5)" was hard to read (and said "1 points") | Show both averages and a one-line verdict: "…averaged 4.1 out of 5, random picks 3.1. The algorithm has taste." / "Random is winning. The algorithm has some homework to do." / "Too close to call. More ears needed." The averages are now per-visitor too, so they always agree with the difference | Adopted (I asked for plainer, more playful copy) | Pooled averages could disagree with the per-visitor difference (e.g. "4.2 vs 3.0, 1 point higher") |
| 10 | Naming the page | "Taste Check" at `/taste-check`, matching the "Fit your taste? →" link. The API and tables keep the method's name (`blind_tests`) | Adopted (I chose it from three options) | "Blind Test" didn't match the entry copy; "Taste Test" was a mouthful. Renaming tables would need a migration and visitors never see them |
| 9 | Plain language on the results | "Picked for you" / "Random pick" instead of "Recommended" / "Control"; your round summed up in a sentence; the overall result in words, claiming a difference only once the 95% CI excludes zero | Adopted (I asked for clearer copy) | "Control" and raw CI numbers meant nothing to visitors. The CI still decides what's said |

Verified locally with real APIs: a round mixes recommended and same-genre control songs; rating reveals them; a second rating gets 409, no cookie 404, a cross-site Origin 403, an out-of-range rating 400; stats update. The page fits one screen at 375×667 with no console errors.

## 2026-11-09 · Sharing and housekeeping

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | Shared links show a bare URL | Open Graph and Twitter card tags on every page via `useShareMeta`, with absolute URLs built from the request's origin and a 1200×630 image in the site's own style (`public/og-image.png`, source `scripts/og-image.html`, rendered with headless Chrome) | Adopted (I asked for it) | Needed to collect Taste Check ratings from friends. A dynamic image per page (e.g. nuxt-og-image) would add a dependency for little gain |
| 2 | GitHub Actions warned that Node 20 is deprecated | `actions/checkout@v7`, `actions/setup-node@v7`, `pnpm/action-setup@v6` (all Node 24), plus `permissions: contents: read` from the security review | Adopted (I asked for it) | |
| 3 | ESLint warned about `<br />` written by Prettier | `vue/html-self-closing` accepts either form for void elements; everything else keeps Vue's defaults | Adopted (I asked for it) | Requiring `/>` would rewrite every `<input>`; turning off format-on-save would fight the editor |
| 4 | The home page had no `<title>` (tabs and bookmarks showed the URL) | `app.vue` sets "Music Recs" as the default for any page without its own title; the test mounts the whole app to check it | Adopted | I first also set it in `index.vue` only so a page-only test would pass; one source is enough, and the test now checks what visitors see |
| 5 | Preview image subtitle | "Pick 1–3 artists you love. Get recommendations you can preview.", the home page's own words | Adopted (my call) | "Flip through records" only makes sense once you've seen the crate |

## 2026-11-09 · A personal domain

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | The demo URL ended in `-roan.vercel.app` | Bought `ellenchen.dev` (Cloudflare Registrar) and serve this project at `musicrecs.ellenchen.dev`: a CNAME to Vercel with Cloudflare's proxy off, so Vercel issues the certificate | Adopted (my call) | A personal domain holds the portfolio site and every project as subdomains; a per-project domain wouldn't. `musicrecs.vercel.app` was free but still looked temporary |

No code changes were needed: link previews build URLs from the request's origin, the CSP uses `'self'`, and the CSRF check compares the Origin with the request's host. Verified on the new domain: Let's Encrypt certificate, security headers, previews pointing at the new domain, functions in sin1, same-origin POSTs allowed and other origins refused.

## 2026-11-10 · End-to-end tests

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | How to keep E2E off the real Last.fm and iTunes, when the server (not the browser) calls them | Seed the cache tables in a separate `music_e2e` database by running the real `getRecommendations` against fake clients that serve recorded fixtures; run the server with a fake Last.fm key behind a proxy that refuses every connection, so a cache miss fails at once. The seed refuses non-local databases (it empties every table) and checks that every card has a preview | Adopted | `page.route` only sees browser requests. A fixture mode inside the server would put test code in production; hand-written `INSERT`s could drift from the schema |
| 2 | Dev server or production build | `nuxt build` + `node .output/server/index.mjs` on port 3100, rebuilt by Playwright's `webServer` on every run (a few seconds) so a run from the editor never tests a stale build | Adopted | The build has the CSP and security headers, so a CSP that blocked previews would fail the test; `nuxt dev` would hide it |
| 3 | How to prove a preview really plays | Answer preview URLs with a generated silent WAV, and record `currentTime` from `HTMLMediaElement.prototype.play`, because the player's `<audio>` is never in the DOM | Adopted | The Pause label alone appears before `play()` resolves. Playwright's Chrome for Testing can play AAC, so `channel: "chrome"` isn't needed |
| 4 | Where E2E runs in CI | Its own job, in parallel with typecheck/lint/test, uploading the trace report on failure | Adopted | The browser download is slow; the fast checks shouldn't wait for it |
| 5 | The "preview within 30 seconds" criterion | Not measured by E2E: with seeded data the timing means nothing. A separate smoke test (`tests/smoke/`) opens the live site, adds an artist, skips records without a preview and plays one, timing the whole thing. Daily in GitHub Actions plus manual runs; one artist a day from a list of 31, longer than the 30-day cache, so it usually measures the uncached path | Adopted | On every push it would test the old deploy and spend real API calls. First run: 6.5 s |
| 6 | Is 30 seconds the right bar? | No: I asked for best-practice standards. Each phase gets a good and a poor threshold from Core Web Vitals (TTFB, LCP, INP; LCP's thresholds for Recommend → records) and Nielsen's limits (1 s for Play → sound, 10 s for the whole flow). Over poor fails the run; between the lines is only reported. Desktop and a throttled phone (Lighthouse's mobile profile) | Adopted | One total hides which part is slow, and visitors' patience is far shorter than 30 s. Measured: uncached Recommend → records 3.9–5.3 s (poor), Play → sound on the phone 1.7–2.4 s (needs improvement); everything else good |

## 2026-11-10 · Show the records, then their previews

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | Uncached recommendations took 4–5 s (over the 4 s "poor" line) because the API looked up all ten previews before answering | `/api/recommendations` answers right after the similar lists, with previews only if cached; the rest are `pending`. The page fetches each from `/api/previews`, nearest record first, three at a time. The Taste Check still waits for every preview (`previews: "wait"`) | Adopted (I asked for it) | Streaming one response (server-sent events) would need a different client and caching; a per-card endpoint reuses `getArtistTrack` and the cache as they are |
| 2 | What the Play button shows while a preview loads | The same teal button, disabled and `aria-busy`, with a spinning ring in place of the triangle. Labelled "Loading preview of <artist>", since the track isn't known yet | Adopted (my call) | I first built a separate paper-colored loading button; one button whose icon changes is simpler and nothing moves when the preview arrives |
| 3 | Rate limit for `/api/previews` | 60 a minute per IP: 10 per page, and someone exploring quickly opens a few pages a minute. Uncached lookups are still capped site-wide by the external budgets | Adopted | |
| 4 | The smoke test missed LCP when it typed too early | Wait for the largest paint before typing (the browser stops measuring LCP at the first input); add a "Records → first preview ready" phase (≤ 1 s good, > 2.5 s poor) and time the whole flow by wall clock | Adopted | |

Measured on a local production build with real APIs, uncached (desktop): records 2.1 s, first preview ready 0.8 s later, whole flow 4.0 s, all good. On the throttled phone, Play → sound (1.9 s) still needs improvement: preloading the current record's preview is next.

## 2026-11-10 · Starting previews sooner

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | Play → sound takes about 2 s on a throttled phone | Tried preconnecting to `audio-ssl.itunes.apple.com` (where every preview lives) on the recommendations and Taste Check pages, then removed it | Rejected (my call) | Keep only changes the measurements support, and this one didn't show a clear gain (below). Preloading the viewed record's preview (about 1 MB each) was set aside before trying: Safari on iPhone ignores preload, it spends data on records nobody plays, and the smoke test, which presses Play at once, wouldn't show it |

Measured on the throttled phone (local production build, 3 runs each): 2.02 s on average with preconnect, 2.12 s without. The gain is within run-to-run noise. Chrome's emulated slow 4G adds its latency per request, not per network round trip, so it doesn't charge for the handshakes that preconnect saves; on a real mobile link the saving should be larger, but this setup can't show it. Most of the 2 s is downloading the start of a 1 MB file at 1.6 Mbps.

## 2026-11-10 · Recommendation reasons

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | When reasons are written | After the records are on screen, from `/api/reasons`, one Claude Haiku 5.5 call per list; "Similar to …" until then | Adopted (I approved the design) | Inline would add 1–3 s to the list we just made fast |
| 2 | What the client may send | Only the recommendations query; the server rebuilds the list from its cache | Adopted | Otherwise the endpoint could make the model write about any text, or serve as a free LLM |
| 3 | Cost control | Cache per seed set + artist + prompt version (nulls cached too), 300 calls a day site-wide (`daily:` counters now survive the hourly cleanup), 20 a minute per IP, and a $5 monthly limit in the Console. Measured: about 900 input and 530 output tokens, roughly $0.0004 a call | Adopted | |
| 4 | Model settings | Structured output (`zodOutputFormat`) plus our own zod check, thinking off, effort low | Adopted | A line of copy needs no reasoning |
| 5 | First quality check (6 lists, prompt v1) | Most reasons ran past 80 characters (median 85) and about 3 in 60 got a biographical fact wrong (a hometown, a nationality, an instrument). Prompt v2 asks for 60 characters or fewer and to describe the sound, not the biography | Adopted (I asked for the check) | Every wrong fact was biography; descriptions of the sound held up |
| 6 | Second check (prompt v2) | No wrong facts found in 56 reasons; median length 67, 3 over 80 (dropped, so those records keep "Similar to …") | Adopted | The model doesn't count characters exactly; the 80-character cap catches the rest |
| 7 | Marking AI text | A solid ink tag with a four-point star and "AI" before the reason, the reason in full ink rather than the muted color, "AI-written reason" for screen readers, and the sources in the tooltip | Adopted (I chose option A of two) | My first outlined "AI" box was too easy to miss. Option B, a teal "AI'S TAKE" sticker above the name, was more visible but needed about 16px more height |
| 8 | Swapping "Similar to …" for the reason looked jumpy | While reasons load, the line shows a flat pulsing bar; then either the reason or "Similar to …", never one replaced by the other | Adopted (I asked for it) | No shimmer: the theme has no gradients |

The reasons explain a list the algorithm already chose; they don't change the order, and the Taste Check still measures the algorithm alone.
| 9 | The AI tag was still too small, the native `title` tooltip slow and unstyled, and the reason cut off on phones with no way to read it | The tag uses the reason's font size. The line is a button that opens a site-styled tooltip with the whole reason and its sources: at once on mouse hover, on tap for touch screens, closed by Escape, a tap outside or changing records | Adopted (I asked for it) | Hover-only would leave phones without the full reason |

## 2026-11-10 · Phone fixes

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | Every page scrolled a little on iPhone | `app.vue` wrapped pages in `min-h-screen` (100vh), which iOS Safari makes taller than the visible page; now `min-h-dvh` | Adopted | Chrome's phone emulation treats vh and dvh alike, so it only showed on a real iPhone |
| 2 | The autocomplete list went off the top of the screen with the keyboard up | Its height is fitted to the visible area (`window.visualViewport`), measured from the list's anchored edge, on open and whenever the visible area changes; at least two rows | Adopted | The keyboard shrinks the visible area without changing 100dvh, so CSS alone can't size it |
| 3 | Component tests failed with "AbortError: The animation was canceled" after the skeleton landed | Test setup marks a cancelled animation's `finished` promise as handled, as browsers do per the Web Animations spec | Adopted | happy-dom rejects it unhandled; the tests passed but Vitest failed the run |

## 2026-11-11 · Faster, smarter artist search

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | On iPhone, suggestions took long enough to look broken | "Searching…" with a spinner from the first keystroke (not after the debounce), and "No matches. Press Enter to add it anyway." when nothing matched | Adopted (I asked for it) | Measured: production search took 1.7–3.2 s, almost all of it Last.fm's own `artist.search` (1.6–1.8 s called directly) |
| 2 | Last.fm's search matches whole words: "hiatus kai", "tame imp" and "beach ho" found nothing, and "radioh" found Radish but not Radiohead | A: with more than one word, also search without the half-typed last word, in parallel, and keep names that start with what's typed (listed first). B: `/api/artists/known` matches the start of any word in names already in our database (seeds and similar-artist lists), most-listed first, in about 10 ms; the page shows these while Last.fm searches and adds Last.fm's extras below without reordering | Adopted (I chose A + B) | Other sources that match prefixes (iTunes, MusicBrainz) allow 20 a minute or 1 a second, too few for typing |
| 3 | Rate limits | `knownSearch` 120 a minute per IP (database only, asked with a 150 ms debounce); Last.fm search unchanged at 60 | Adopted | |
| 4 | The reason skeleton bar was 10px against 14px text | 14px (`h-3.5`), the text's size | Adopted (I asked for it) | |

| 5 | Review of A + B: late answers reopened the list after blur or Escape, Last.fm's answer reset the keyboard highlight, narrowing the search made the list collapse and grow again, a failed instant search was remembered as "nothing", the two steps could send the same request twice, and multi-word searches spent two Last.fm calls per keystroke | The search moved out of `SeedInput` into `useArtistSearch`, one flow per typed text: keep what still matches at once, add our matches after 150 ms and Last.fm's after 400 ms, use an answer only if it's for what's typed now and the list is open, share in-flight requests, and cache only complete answers. The highlight follows its name. On the server each Last.fm call is cached by its own text, so "hiatus kai", "hiatus kaiy"… share one search for "hiatus" | Adopted (I asked for the refactor) | The bugs were all timing between two watchers, two caches and a request counter; one flow fixed them together instead of patch by patch |
| 6 | `/api/artists/known` scans `artists` and `artist_similar` with `LIKE` on every keystroke pause | Left as is for now; add a `pg_trgm` index (or a deduplicated names table) once `artist_similar` reaches tens of thousands of rows | Deferred | A few thousand rows today: milliseconds |

The server-side search cache lives in each Vercel instance's memory, so it rarely hits across visitors; B makes that matter less. It now caches each Last.fm call (`lastfm-artist-search`) rather than whole answers, so changed merging logic is never served stale.

## 2026-11-11 · Previews kept playing on the next page

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | A preview started on the recommendations page kept playing on the Taste Check | A client plugin stops the shared player whenever the route's path changes; query-only changes (exploring a level) keep playing | Adopted (I reported the bug) | One `<audio>` serves the whole app, so nothing stopped it. Stopping in each page's leave guard would work too, but every new page would have to remember it |


## 2026-11-16 · Smoke test failed: Recommend → records 4.61 s (Khruangbin)

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | Where did the 4.61 s go? | The Playwright trace showed 3.77 s waiting on `/api/recommendations`. Measured live: after 6+ minutes idle, with the function already warm from `/`, the first DB-only request (`/api/stats`) took 2.1 s and the next 0.16 s. Neon scales to zero after 5 minutes and its first query pays the wake-up and a new connection. An uncached artist on a warm server takes 1.2 s, so Last.fm is not the main cost | Diagnosed | Every desktop run (the first of the day) paid this, landing at 2.9–3.4 s; Khruangbin added a slower Last.fm moment and crossed 4 s. Real visitors usually hide it, because the autocomplete (`/api/artists/known`) queries the DB while they type; the smoke test's `fill()` skips that, and so do returning visitors with saved seeds |
| 2 | How to hide the wake-up | Server middleware (`server/middleware/wake-db.ts`) runs `select 1` in the background (`event.waitUntil`) whenever a page renders, at most once a minute per server instance (`createDbWaker`); API, asset and file requests are skipped. Failures are swallowed and retried on the next page | Adopted (my call, revised after review) | The first version was a `POST /api/warm` called from the home page on mount. Review found it started only after hydration (about 1 s of head start against a 2 s wake-up), missed visitors who open `/recommendations` or `/taste-check` directly, and refired on every return to the home page. Waking during the page render starts about 1.5 s earlier, covers every entry page, and needs no public endpoint or rate limit. Alternatives: make the smoke test type key by key (tunes the test rather than the site), keep Neon always on (paid plan), a keep-warm cron (burns compute hours around the clock). Left: Vercel may send the API request to another instance, which still opens its own connection (Neon itself is awake) |
| 3 | Does the smoke test need to run every day? | After each production deploy and weekly (Monday 02:17 UTC), plus by hand. Vercel reports deploys as a commit status (context `Vercel`), not a GitHub deployment, so the workflow listens for `status` and runs only on Vercel's `success` for `main`. Job-level `concurrency` cancels a run when a newer deploy arrives | Adopted (my call) | Our own regressions only arrive with deploys, so a run right after each one finds them at once and points at the commit; outside changes (Last.fm, iTunes, Neon) don't need same-day detection on a portfolio project. Fewer runs also means fewer false alarms from CI network jitter and fewer real API calls. Concurrency sits on the job because every status event (including Vercel's `pending`) starts a workflow run, and a workflow-level group would let those cancel a running test |
| 4 | After the deploy-triggered run: "Records → first preview ready" took 2.82 s (Radiohead), the first run where the first record's preview wasn't cached | Two causes. (a) Thom Yorke's own lookup is about 1 s (Last.fm 0.45 s, the TW store matches), but three preview requests that started together took 0.86, 2.8 and 3.0 s right after the deploy: most likely new instances, each with a cold start and its own DB connection. No change; one data point. (b) A real bug found while measuring: Last.fm's "Altin Gün" never matched iTunes' "Altın Gün", so all three stores were searched one after another (2.2 s) and the card still had no preview. `pickTrack` now tries exact matching first and, only if nothing matches, ignores accents and treats every kind of i as the same (`lookalikeKey`, moved to `shared/utils/` from the autocomplete's duplicate check) | Adopted (I asked for the fix) | Database keys still keep accents (exercise 1: Sigur Rós and Sigur Ros could be different artists); a false lookalike here is unlikely because the iTunes search already includes the song title. Artists already cached as "unavailable" stay that way until their 30-day cache expires |
| 5 | Phone "Play → sound" failed twice at ~4 s (Radiohead). Is the budget too strict? | No: shrink the side covers. A bare page on the same throttled profile plays the preview in 0.4–0.7 s (Radiohead's file is ~0.3 s slower than others: Apple's encoding puts 75 KB of padding before the audio). In the app, the page starts about 10 covers at 600 px (~600 KB) as the records appear, and on 1.6 Mbps they take the bandwidth the audio needs. Only the current record now loads the 600 px cover; every cover shows a 300 px one underneath (`coverUrl`). Measured locally with the smoke test's phone profile: 3.86–4.04 s → 2.39–2.46 s | Adopted (my call) | First tried giving the phone LCP thresholds for this phase; dropped once the bare-page measurement showed the time was the page's, not slow 4G's. The small cover stays underneath because changing an img's `src` blanks it until the new file arrives (probed in the browser); the cost is ~30 KB more for the current cover (2.12–2.49 s with one img whose src switched). Still near the 2.5 s line on the phone: the remaining side covers (~300 KB) still share the link; loading them after the current cover and its preview would be the next step |
| 6 | Phone "Play → sound" still near 2.5 s after shrinking side covers | Side covers wait until the first preview is actually playing (the audio element's `playing` event, not the click), the visitor moves to another record, or 2 s pass; until then the side slots show their records without sleeves. Measured locally with the smoke test's phone profile: 2.39–2.46 s → 1.25–1.55 s (3.86–4.04 s before both changes) | Adopted (I asked for it) | Waiting for the click alone would start the covers at the same moment as the audio. Cost: every visitor, including fast desktops, sees the side covers about 2 s later unless they play or move first. Rejected `fetchpriority="low"`: the covers and the audio come from different Apple hosts, so browsers don't trade bandwidth between them |
| 7 | Side slots showed bare records for the first 2 s; a smoother look is a blurred cover first | Every cover starts as a 30 px image (about 1.5 KB; ~15 KB for ten) blurred to fill it (`blur-md`, scaled 110% and clipped so the edges stay sharp). Sharp images (`CoverImage`) fade in over it with motion-v once their file has fully arrived: 600 px for the current record at once, 300 px for the others when sideCoversReady (unchanged: first preview playing, a move, or 2 s). The current record no longer loads a 300 px layer up front. Measured locally with the smoke test's phone profile: 1.20–1.23 s (1.25–1.55 s with bare records, 3.86–4.04 s originally) | Adopted (my call, with the blur-first idea) | `CoverImage` also checks `img.complete` on mount, because the page renders on the server and a cached file can finish before Vue listens for `load`. The blur is a filter on a photo, not a gradient, glow or shadow, so it stays within the theme's rules. Alternatives: a pixelated 30 px cover (`image-rendering: pixelated`) would suit the retro look but reads as broken rather than loading; a solid placeholder color per cover would need the color from somewhere |
| 8 | Is there a better fix than the blur and the 2 s wait? | Load covers as WebP: Apple's CDN serves any cover as `.webp`, about a third of the JPEG (600 px: 22–35 KB instead of 60–103 KB; 300 px: 10–14 KB instead of 21–36 KB). Each cover starts as its 1×1 JPEG (~0.8 KB) stretched into a flat fill of its average colour, then sharp WebP covers fade in over it: 300 px for every record, 600 px on top for the current one. The 2 s wait (#6) and the blur (#7) are removed. Measured locally with the smoke test's phone profile: 1.48–1.79 s (with the wait kept: 0.94–1.10 s; 3.86–4.04 s originally) | Adopted (my call) | WebP cuts the bytes behind the problem instead of moving them later, so the wait isn't needed: about 0.4 s slower, but a second under the 2.5 s line, simpler, and no placeholder period on fast screens. The flat colour fits the theme's flat fills and needs no filter, so slow phones don't pay for blurring while covers animate. The 1×1 stays JPEG: as WebP it's 3.3 KB, its header outweighing the pixel. Safari has WebP since 14 (2020) |


## 2026-11-17 · E2E tests for Explore and the Taste Check

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | How to seed Explore | The E2E seed runs `getRecommendations` a second time, from the first Radiohead record with the same exclude list the page sends; that artist gets made-up info and twelve made-up similar artists ("<artist> Circle N"), so the level shows only new names. The test reads the artist from the Explore button instead of hard-coding it | Adopted (my call) | Same seed-through-the-cache approach as the main flow. Recording real Last.fm fixtures for one more artist would add files for nothing the test checks |
| 2 | The Explore test found two `aria-current="page"` links in the breadcrumb | Parent crumbs pass `aria-current` as undefined. Vue Router marks a link exact-active by path and params, ignoring the query, so on `?seed=Radiohead&explore=X` the link to `?seed=Radiohead` also claimed to be the current page | Adopted (found by the new test) | Screen readers announced two current pages. A `custom` RouterLink would also work but needs its own markup for the same result |
| 3 | Starting a Taste Check round called Last.fm's `tag.getTopArtists` live every time, which the E2E server blocks | Cache genre charts in Postgres: new `tag_charts` table (migration 0006), `getTagChart` with the same cache-aside rules as artists (30 days, upsert, errors not cached; an empty chart isn't cached either, since it would fail that genre's rounds for a month), keyed by `tagKey` so "J-Pop" and "jpop" share a chart. The E2E seed fills it and the chart artists' tracks | Adopted (I chose it) | Also a real gain: one fewer Last.fm call per round and a faster Start. Rejected: an optional `LASTFM_BASE_URL` with a local fake Last.fm (a test-only knob in production code and a second server), and answering `/api/blind-tests` in the browser (leaves the server untested; component tests already cover the page) |
| 4 | Review: the new E2E tests clicked Explore and Start straight after a server-rendered page appeared | `waitForHydration` waits until Nuxt's `isHydrating` turns false (read from `#__nuxt.__vue_app__.$nuxt`), and a shared `test` fixture (`tests/e2e/fixtures.ts`) fakes the outside world for every spec | Adopted (from review) | A click before Vue attaches its handler is lost and the test times out on slow CI. The main flow keeps its retry in `addArtist`, which also covers typing. Alternatives: retry the click until the URL changes (could explore a level too deep once a click lands) |


## 2026-11-17 · Slow first preview right after deploys

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | Smoke test after f3374f3's deploy: desktop "Records → first preview ready" 3.34 s (Arctic Monkeys); 2.82 s the day before | Diagnosed as cold servers, not the APIs: a rerun (cached) passed, an uncached preview on the warm live site (Parcels) was ready in 0.29 s, and 8 concurrent requests for already-cached previews on a quiet site took 0.15 s for two and 1.0–2.9 s for the rest, in pairs about 0.8 s apart; the same burst again took 0.15–0.55 s. Neon wasn't asleep (0.27 s after 6.5 idle minutes), and Fluid compute is on | Diagnosed | The pairs look like queueing for something with few slots. Each instance's pool had `max: 3`, and with Fluid compute one instance serves many requests at once, so the guess is the pool; CPU on a cold instance is the other suspect. Locally a fresh server boots in 0.35 s and its first preview request takes 0.10–0.17 s, about 0.1 s of it the Anthropic SDK that `clients.ts` loads for every route |
| 2 | What to change first | Raise the pool to `max: 10` and add a `Server-Timing` header to every response: total time, time in the database (including waiting for a connection), the first query, and how long the instance has been up. Query times come from wrapping postgres.js's `unsafe` (`timeQueries`); the request is found through Nitro's `experimental.asyncContext` | Adopted (I chose 1 + 2) | One deploy both tries the likely fix and shows whether it worked. PgBouncer accepts thousands of client connections, so 10 per instance is safe. Next if it's still slow: load the Anthropic SDK only in `/api/reasons`, then batch preview requests. Rejected for now: making the smoke workflow wait a minute (hides it from the test, not from visitors) and paying for more CPU (not shown to be the cause) |
| 3 | Measured on the fresh deploy (1bbb88e): 8 concurrent cached-preview requests right after Vercel reported success | Time to first byte was 1.5–2.6 s, but the server's own `total` only 0.33–1.36 s. Five requests waited about 1.8–2.1 s before their handler started (a new instance booting; it had been up 1.3–1.4 s when they began), then took about 0.35 s each, of which the database was 40–70 ms. Three landed on instances that were already up 2.4–3.1 s, but their first query took 0.7–1.05 s (most likely Neon waking after about 20 idle minutes). A second burst: 0.15–0.37 s, with 5–16 ms in the database. That deploy's smoke run passed, but its artist was already cached | Measured | The pool isn't the bottleneck any more: five concurrent requests on one fresh instance each got a connection in under 70 ms, with no queueing. What's left is booting new instances (about 2 s, even with Fluid compute it started at least three for eight requests), Neon waking (about 1 s) and the route's first run (about 0.3 s). These only hit the first visitor after a deploy or a long quiet spell |


## 2026-11-17 · Popularity setting (mainstream ↔ obscure)

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | Where popularity comes from: only 71 of 1,276 cached candidates had a listener count (Last.fm's similar-artists call doesn't return one) | Only off Balanced: look up `artist.getInfo` (through the existing 30-day `artists` cache) for the 30 most similar candidates, re-rank, keep 10. Measured: 2.6 s for the first off-middle query on new seeds, 28 ms after; Balanced makes no extra calls | Adopted (I chose it) | Rejected: always looking up 30 (every uncached list about 3 s slower) and the top track's listeners (one hit inflates it, and it still needs 30 lookups). A failed lookup counts as "no popularity score", not as zero listeners |
| 2 | The formula | Ranks again, like v2: `1 / (5 + similarity rank) + 2 / (5 + popularity rank)` within the pool, where popularity rank 1 is the most listeners (Mainstream) or the fewest (Obscure). Equal counts share a rank | Adopted (my call) | Raw or log listener counts would let Arctic Monkeys' 7 million swamp everything. Weight 1 made swapping two artists' ranks an exact tie, so the setting barely moved the list; the pool is already the most similar artists, so 2 is safe. Not a new algorithm version: Balanced is exactly v2 |
| 3 | How many stops, and what control | Three named stops as a radio group styled as one segmented control (`PopularityPicker`), beside the heading; the chosen block slides with a motion-v `layout-id`. The URL carries `&popularity=…` only off Balanced, changing it replaces the history entry, and the records dim while the new list loads | Adopted (I chose 3 stops; the control is my call) | With three stops the names are the point; radios give arrow keys and screen-reader support for free, and a draggable range adds nothing. `replace` keeps Back meaning "up a level". Focus stays in the picker when only the setting changes |
| 4 | The Taste Check | Each round stores its setting (`blind_tests.popularity`, migration 0007, default `balanced`); a version's stats count Balanced rounds only | Adopted (I chose to record it) | Otherwise Obscure rounds would shift v2's number, and there'd be no data on whether the settings are any good. Comparing the settings comes with the results page |


## 2026-11-17 · Results page (/stats)

| # | Question | Decision | Status | Reason / alternatives |
|---|---|---|---|---|
| 1 | What the page leads with | One large number: the current version's difference (picked − random, Balanced rounds), with the plain-words verdict the Taste Check already uses, then both averages as two labeled bars on the same 0–5 scale | Adopted (my call) | The data's job is a single headline, so a figure beats a chart. Two bars are enough to show the gap; the interval is given in words because an error-bar plot needs explaining |
| 2 | Colours within the theme | Bars sit on a paper panel with ink outlines, teal for picked and `ink-soft` for random; each bar has its name and value next to it, and tables repeat every number | Adopted (my call) | The palette check flagged teal on the pink background at 1.55:1 contrast, so colour can't be the only cue. Theme tokens only, flat fills |
| 3 | Comparing settings and versions | Tables, not charts: per popularity setting for the current version (hidden while only Balanced has rounds) and per version (hidden with one version). With one listener the interval cell says "Needs 2+ listeners" | Adopted (my call) | These groups will have few listeners for a while, and a bar per group would suggest differences the intervals don't support. `computeGroupStats` generalizes `computeStats` so both groupings share the per-visitor math |
| 4 | Where the numbers come from | `/api/stats` now returns `{ versions, settings }` (types in `shared/types/stats.ts`); the Taste Check links to the page after a reveal | Adopted (my call) | The existing `versions` shape is unchanged, so the Taste Check's own summary keeps working |
| 5 | Where else to link the page from | The Taste Check's intro, after "They're how this site measures whether its recommendations work.": "See everyone's results →". The link after a reveal stays; README links the live page | Adopted (I asked for it, then moved it) | First tried a quiet link under the home subtitle; on screen it sat between the subtitle and the input and pulled attention from the one action there, and new visitors haven't heard any recommendations yet. The intro is where the visitor reads the question the page answers |
| 6 | After the results there was no way back to the list, only Home and starting over | The Taste Check's links carry the seeds and setting (`resultsLocation`: `/stats?seed=…&popularity=…`). The results page then shows Home › seeds › Results and, after the numbers, "Back to your recommendations" (primary) and "Take another Taste Check". Opened without seeds (a shared link), it shows Home › Results and "Pick artists" | Adopted (I reported it) | Same rule as every other page: the URL carries where the visitor came from. The seeds don't change the numbers, which are everyone's. Browser Back also worked, but the page itself offered no way |
| 7 | The info badge on "About your ratings" | A round light badge with an ink "i" at the start of the label. The theme rule now reads "circles are only for the sun and small icon controls" | Adopted (I asked for round) | A 10 px "i" in the label's own colour read as a letter; a square badge was clearer, and round reads as an info icon at once. Play buttons were already round, so the old rule ("the only circle is the sun") no longer matched the site |


## 2026-11-18 · Streaming the reasons, with visible failure states

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | What to build first for AI-interface patterns | Three options: stream the existing reasons with real failure states (A), a taste agent showing tool-call progress with a review step (B), regenerating and rating reasons (C); A first, since B and C build on its stream, state machine and recorded fixtures | A first | It changes a feature that already exists, with the least risk |
| 2 | Stream characters or records | Records: a reason is one line, so character-by-character shows little; each record's reason is sent when its JSON entry completes, the record on screen first | Adopted | |
| 3 | Transport | Server-Sent Events from `/api/reasons`, read with `fetch` (`$fetch`, `responseType: "stream"`) and a small parser, not `EventSource` | Adopted | SSE is one-way plain HTTP and works on Vercel; `EventSource` reconnects by itself and would ask again after the stream ended. WebSockets are two-way and awkward on serverless |
| 4 | What the line says in each state | "Finding the words…" while writing; the reason; "Similar to …" when the model had nothing; "Similar to … · AI's resting today" over the daily cap; "Couldn't find the words · Retry" or "Taking too long · Retry" | Adopted ("Finding the words…" is my choice of three) | Every outcome is visible instead of silently falling back. "Thinking…" was considered and dropped: thinking is off for this call, and "Listening…" would suggest the model heard the song |
| 5 | Does Retry waste calls | No new endpoint: Retry calls `/api/reasons` again. The server sends cached reasons at once and asks the model only about the missing records; each reason is now saved the moment it arrives, so a stream that fails at record 7 keeps records 1–6 | Adopted | Before, nothing was saved until the whole answer arrived. Each retry still counts against the 300-a-day cap |
| 6 | Timeouts and leaving | 20 s for the model, then `stopped: timeout`; a closed connection cancels the model call. The SDK's own retries are off, since a retried stream would repeat entries already sent | Adopted | Tokens nobody will read cost money |
| 7 | Tests without calling Claude | The writer's tests replay the recorded answer as the API's event stream; `pnpm record:reasons` now saves the raw stream for next time. The smoke test answers `/api/reasons` with `stopped: off` | Adopted | Keeps the rule that only real visitors trigger LLM calls |


## 2026-11-18 · By vibe: a tool-using agent for seed artists

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | LLM alone, LLM plus a Last.fm check, or an agent with tools | An agent: Claude chooses Last.fm lookups, the server runs them; a check-only version as a cheaper first step | Agent | Tool calls with visible progress are the point of the feature; an LLM alone could name artists that don't exist on Last.fm, which the recommendations then can't find |
| 2 | Where it lives on the home page | Four options: two modes on the home page, a secondary button, one input for both, or describing as the main path | Two modes, "By artist \| By vibe", By artist first | I wanted both ways visible on the home page; a dropdown entry was too hidden. By artist stays first: it's free, instant, and what the eval is built on |
| 3 | Copy | Toggle "By artist \| By vibe"; subtitle "Name a few artists, or just describe what you're in the mood for."; two examples taking turns as the placeholder; "Find artists" in vibe mode | Adopted | |
| 4 | Where the visitor reviews the suggestions | First proposed sending them back to the home page's tags | On `/describe` itself, then Recommend straight to the recommendations | Going back home was one step too many. The suggestions become the seeds store's picks, so the home page's tag style and Recommend work there unchanged. A search box for adding artists was there at first; I dropped it as clutter, since "By artist" covers adding by name |
| 5 | Keeping the agent honest | Only artists a lookup returned may be suggested; an invented name goes back as a tool error, with one more chance; the description sits in `<description>` tags and the tools are read-only | Adopted | Grounding by a rule the server enforces rather than by asking nicely |
| 6 | Limits | Six lookups (then `tool_choice` forces the answer), 30 s, 100 runs a day, 6 a minute per visitor, cancel when the connection closes; a reload or shared `/describe?q=…` link waits for a click | Adopted | Each run is several model calls; nobody should spend one just by opening a URL |
| 7 | Switching modes moved the whole block down | Both panels share one grid cell, the hidden one `invisible` and `inert`; the vibe box follows SeedInput's sizing and short-screen rules, and the hint is short enough not to wrap | Adopted (I reported it) | On wide screens the block is vertically centred, so any height change moved it. Measured: the toggle and button stay at the same pixels in both modes at desktop, tablet, phone and short landscape |
| 8 | The site still introduced itself as "pick 1–3 artists" | Default meta description, og image (re-rendered from `scripts/og-image.html`), README intro and status, SPEC, CLAUDE.md, and the GitHub repo description and topics (llm, ai-agent, anthropic-claude, server-sent-events) now mention both ways in. Each page's own title and description were already right | Adopted (I approved the copy and the GitHub edit) | The og image adds no "AI" wording: "describe a vibe" is the hook in a chat preview |
| 9 | Before the first lookup appeared, nothing showed that the AI was working | A pulsing line while the model decides, in the same muted italic as "Finding the words…": "Reading your description…" before the first lookup, "Deciding what to look up next…" between lookups; hidden while a lookup shows its own progress | Adopted (I reported it) | The model's first turn and each later one take a second or two with no event to show, so the page looked stuck |


## 2026-11-19 · The first preview after a deploy, fixed at the source

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | The deploy smoke run for 68b08dd failed again: desktop "Records → first preview ready" 2.83 s (Mac DeMarco). Why, after 11-17? | 11-17 only diagnosed it (pool 3 → 10, Server-Timing) and stopped there; the cause stayed. The failed run's trace, read through Server-Timing: three `/api/previews` requests left in the same millisecond; the record on screen (LOVING) landed on an instance up 1.3 s and took 2992 ms (handler 1175 ms, so about 1.8 s waiting for the instance to boot), while VACATIONS, sent with it, took 1031 ms on an instance up 21 s. Its database was fast (55 ms), so it isn't the pool | Diagnosed | I asked for the root cause rather than another workaround |
| 2 | How to fix it at the source | One request per page: `/api/previews` takes every pending artist and streams each preview back (SSE) as it's found, nearest first, three lookups at a time on the server; a retry asks for one artist. No burst, so nothing makes Vercel start new instances, and the request most likely reuses the warm instance that just answered the list | Adopted | Rejected: making the smoke workflow wait a minute (hides it from the test, not from the first visitor after a deploy) and streaming previews inside `/api/recommendations` (guarantees the same instance, but that endpoint also serves SSR and the level cache, a much bigger change). Also from 10 requests a page to 1, easier on each visitor's rate limit. Verified locally: an uncached list made exactly one request carrying all ten artists |
| 3 | Review: does it fix it for real visitors? | Not fully: the page started the reasons stream in the same moment, so a real visitor still sent two requests together (the smoke test answers reasons in the browser, so it couldn't see this). Reasons now start once the first missing preview has arrived, so the preview the visitor is looking at always goes alone. The review also found: Retry was ignored while the rest of the page was still streaming (each artist is now freed as it arrives); one failed request failed every card, so Retry now retries every failed card of the page in one request; and the three SSE routes now share `sendEvents` (`server/utils/event-stream.ts`) | Adopted (I asked for the fixes) | Measured on a real build with an uncached list: previews request at 349 ms, reasons at 1188 ms, first preview playable at 1497 ms |
| 4 | Also in that trace | `/api/recommendations` waited 1.5 s on its first database query (Neon waking), most of "Recommend → records" 3.38 s | Next | The wake-up middleware runs when a page renders, which may be too late right after a deploy; to look at once this fix is confirmed |

## 2026-11-24 · The Neon wake-up never ran on Vercel

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | The weekly smoke run on 2026-11-23 failed: desktop "Recommend → records" over 4 s (Vampire Weekend). Why? | The trace's Server-Timing: `/api/recommendations` handler 3695 ms, its first query 2624 ms, on an instance up 3.0 s. Neon waking after a quiet weekend, plus about 0.9 s of Last.fm for an uncached artist | Diagnosed | First suggestion was making the smoke test type key by key, to give the wake-up more head start; the user asked to reproduce the failure first |
| 2 | Experiments on the live site, each after 6.5+ min idle | Neon's first query alone: 745 ms (6.5 min idle), 642 ms (30 min). Home page then recommendations on the same instance, 1 / 3 / 5 s apart: first query 1106 / 1179 / 763 ms. Home page, 5 s, then `/api/stats`: 1109 ms (4 ms warm). The full desktop smoke test passed at 3.25 s | Diagnosed | A longer idle isn't slower, and a 5 s head start saved nothing, so the wake-up wasn't working at all. Typing slower in the smoke test wouldn't have helped. The 2.6 s didn't reproduce |
| 3 | Why the wake-up did nothing | Nitro's `event.waitUntil()` only hands the promise to the platform when `event.context.waitUntil` is set, and Nitro 2.13's Vercel (Node) preset never sets it. Vercel froze the instance as soon as the page's response was sent, with `select 1` mid-flight | Diagnosed | Read in `nitropack/dist/runtime/internal/app.mjs` and `presets/vercel/runtime/vercel.mjs` |
| 4 | How to fix it | A Nitro plugin (`server/plugins/vercel-wait-until.ts`) sets `event.context.waitUntil` to `@vercel/functions`' `waitUntil` on every request, so every `event.waitUntil()` works | Adopted (I chose the plugin) | Alternative: call `@vercel/functions`' `waitUntil` only in the wake middleware (smaller, but `event.waitUntil` stays broken for anything added later). To verify after the deploy: repeat experiment 2's last step and expect `db-first` of a few ms. If it stays in the hundreds, Neon's cold cache also costs something (`select 1` reads no table) and the wake-up should read the tables recommendations use. Not touched: ~2 s to boot a new Vercel instance |
| 5 | Did it work? | Live after fddda0e, after 6.5+ min idle: home page, 5 s, then `/api/stats`: first query 33 ms, against 1109 ms before the fix (6 ms warm). Neon now wakes in the background while the page renders | Verified | Same experiment as row 2's last step. Not checked yet: whether the recommendations request's first query is as fast (the smoke runs will show it) |

## 2026-12-02 · First run of the review agents: previews charged per artist

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | How to review without the writing session grading itself | Reviewer subagents in `.claude/agents/` (kept local, `.claude/` is gitignored), each with one stance and a clean context, every finding backed by a red test, a request or a measurement; a `judge` reruns the evidence and sorts must fix / follow-up / rejected | Adopted | Two copies of one model agreeing averages their blind spots away; evidence decides instead. Trial on ec4237b with security-abuse, performance and abstraction-skeptic |
| 2 | S1 (security-abuse, judged must fix): since ec4237b one `/api/previews` request carries up to 10 artists, but the per-IP limit still counted requests (60 a minute), so one IP could make 600 lookups. Unknown names aren't cached, so about 20 requests used up the site's Last.fm budget (200 a minute) and every other visitor's recommendations got 502 for the rest of the minute | `hitRateLimit` takes a `cost` (default 1) added in the same SQL increment; `/api/previews` validates first and charges `artists.length`. The limit stays 60, now per artist: what one IP could do before ec4237b, well under 200 | Adopted (I asked Claude to fix it) | `server/services/previews-abuse.db.test.ts` fails without the fix (an IP made 200 Last.fm calls) and passes with it (60). Alternatives: lower the request limit to 6 (a retry for one card would cost a whole page), or cache "not found" briefly (still leaves 600 lookups of real artists). Not checked: `recommendations` (10 a minute, dozens of calls when uncached) may also reach 200 from one IP; it predates ec4237b |
| 3 | K1 (skeptic, follow-up): `streamPreviews` hand-rolled a 3-worker queue while `mapLimit` is used 3 times in the same file | Use `mapLimit`, keeping the abort checks | Adopted, folded into the fix above | Same file; all tests green, −3 lines |
| 4 | P1 (performance): reasons start one preview lookup later (measured 418 / 823 / 1533 ms at 400 / 800 / 1500 ms lookups) | Start reasons on a ~300 ms timer instead | Rejected by the judge | 2026-11-19 #3 already accepted it: the preview on screen goes alone, which is what avoids the cold-instance burst |
| 5 | What the trial taught about running reviewers | Give an exact `export PATH=…` (sourcing nvm is blocked); create named worktrees up front, since an agent's own worktree is removed when it finishes without changes; copy `graphify-out/graph.json` in (gitignored); separate ports; the judge reruns evidence that truncates shared test tables one at a time | Noted for a `/review-panel` skill | |

## 2026-12-02 · Last.fm now requires Pro: replacing it

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | The deploy smoke run for e695413 failed: no records within 30 s on desktop and phone (Nubya Garcia). Why? | Not the earlier cold starts: `/api/recommendations` answered 502 "Music data is unavailable". Our key called directly gets HTTP 403, error 33 "Pro Required" on every read method; cached artists still work. Last.fm's API terms now require an active Pro account for anything but scrobbling (the late-November reversal covers scrobbling only), written approval before public pages, and at most 50,000 requests a month | Diagnosed | The 502 hid the cause: the routes map every `LastfmError` to a generic 502 and log nothing. Whatever replaces Last.fm logs the upstream error before mapping it |
| 2 | Pay for Pro, or replace Last.fm? | Replace it | Replace (no paid services for a side project) | Paying wouldn't cover the approval for public pages or the request cap |
| 3 | Which free sources | MusicBrainz (search with disambiguation, MBIDs, tags) + ListenBrainz (similar artists, popularity) + iTunes as now (tracks, previews, covers). Compared against 52 cached Last.fm lists: ListenBrainz and Deezer each covered 46; of their top 10, 4.6 (ListenBrainz) and 6.3 (Deezer) were in Last.fm's top 50 | Adopted | Deezer agreed most with Last.fm but its terms (2026-10-27) require approval, forbid local copies, and forbid using its content with AI/LLMs, which rules out reasons and By vibe; it also returns no tracks in Taiwan. Spotify closed related artists to new apps; TheAudioDB, YouTube and Radio Browser have no similarity data. Agreement with Last.fm only measures "like v2"; the blind test measures quality. Plan: `docs/plans/replace-lastfm.md` |
| 4 | Until v3 ships | Either a small "new artists temporarily unavailable" state first, or leave it | Leave it | The site has no traffic yet; all effort to v3 |
| 5 | Seed identity in URLs | Name plus MBID | Adopted | Names are ambiguous ("Jungle" finds Jungle Brothers first, "Steve Lacy" the jazz saxophonist), and popularity doesn't settle it |
| 6 | Last.fm rows already in production | Delete at the switch | Let them expire within 30 days | v3 must treat rows without MusicBrainz data as stale |
| 7 | Most-listened track needs a ListenBrainz token | iTunes' ordering with a feature/remix/live filter | Adopted | No account needed; a token can come later |

## 2026-12-02 · Review of phase 1 (MusicBrainz and ListenBrainz clients)

`/review-panel` on 53181e1 with security-abuse, performance and abstraction-skeptic. Nothing judged must fix; the follow-ups were fixed straight away.

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Seed MBIDs will come from visitors' URLs (decision 5 above), but the ListenBrainz client sent any string upstream: malformed values, the same seed 50 times, 2,000 seeds in one URL | One helper, `mbidBatches` (`shared/utils/mbid-batches.ts`): only well-formed MBIDs, each once, in batches. `getSimilar` sends 25 seeds per call, `getPopularity` 100 per POST, one call after another | Adopted (I asked Claude to fix the follow-ups) | The reviewer's red tests (`server/listenbrainz/client.abuse.test.ts`) fail without the fix and pass with it. Batches rather than a hard cap, so a caller never loses data silently; the app sends at most 3 seeds, so in practice it's one call |
| 2 | MusicBrainz `getArtists` asked for `limit` = number of MBIDs, but a search page holds at most 100, so 500 MBIDs would return only 100 | Same helper, batches of 100, results merged | Adopted | `server/musicbrainz/client.abuse.test.ts` |
| 3 | `searchByTag("   ")` sent `tag:""` upstream | Return `[]` for a blank tag | Adopted | Spends the site's one-request-a-second budget for nothing |
| 4 | `searchArtists` with a 50,000-character string | No change | Rejected by the judge | `/api/artists/search` already caps the query at 100 characters |
| 5 | Left for later phases (unproven now) | Isolate MusicBrainz free text (names, disambiguation, tags) from prompt injection and cap its length when it reaches the reasons prompt and By vibe (phases 4 and 6); fetch timeouts; log the upstream error text when phase 2 adds logging | Noted | Nothing calls these clients yet |

## 2026-12-02 · Replacing Last.fm, phase 2: budgets and error logging

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Site-wide caps for the new sources | 60 a minute each, separate counters; over budget they throw the client's own error with status 429, like Last.fm's. First built as method wrappers; changed after review to budgeted `fetch` functions (see the review below) | Adopted (plan, Design) | Both APIs allow about one call a second. Per minute rather than per second: a per-second window would fail the second of two visitors arriving together instead of letting MusicBrainz's 503 and the retry absorb the burst |
| 2 | MusicBrainz answers 503 when it's over its per-IP limit, often from shared IPs | Retry once after 1 s; the retry takes from the budget too; other errors aren't retried | Adopted | Recording fixtures showed a 503 followed by success a second or two later. Alternative: a breaker like iTunes' (5 minutes away; too long when 503s are this common). ListenBrainz gets no retry until it shows the same problem |
| 3 | Why the "Pro Required" cause stayed hidden | `logIfUpstreamFailure` (`server/utils/upstream-error.ts`): the three routes that answer 502 log the upstream's error name, status and message first. Applied to Last.fm now, so it covers the routes until v3 | Adopted | The visitor still only sees "Music data is unavailable". A pure helper rather than one that builds the 502: `h3` isn't a direct dependency, and the routes already own their responses |
| 4 | MusicBrainz errors carried only the status | Keep MusicBrainz's own `error` text in the message, like the ListenBrainz and Last.fm clients | Adopted | The log line in row 3 is only as useful as the message |

## 2026-12-02 · Review of phase 2 (budgets and error logging)

`/review-panel` on the uncommitted phase 2 changes with security-abuse, performance and abstraction-skeptic. The skill learned to review uncommitted changes (`prepare.sh --uncommitted` applies them to each reviewer's worktree) after I pointed out that asking for a commit first made no sense.

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | S1 (security-abuse, judged must fix): the budgets charged one token per method call, but `getArtists` and `getPopularity` send a request per 100 MBIDs and `getSimilar` per 25 seeds, so "60 a minute" counted calls, not requests. A 503 retry replayed the whole method, resending batches that had already succeeded | Move the budget and the retry from around each method to around each request: `budgetedMusicbrainzFetch` / `budgetedListenbrainzFetch` return a `fetch` to hand to the client. Last.fm keeps its method wrapper (one request per method) and loses the retry hook it never used | Adopted (I asked Claude to fix it) | The reviewer's scenarios are now in `external-budget.db.test.ts`: 250 MBIDs with a budget of 1 send 1 request and reject with 429 (were 3 requests); a 503 on the second of two batches sends 3 requests (was 4). The file truncates `rate_limits` before each test, which the reviewer's version didn't, so it reruns cleanly |
| 2 | K1, K2 (abstraction-skeptic): wrappers with no production caller yet; single-use options | No change | Rejected by the judge | Unproven (the delete-and-rerun wasn't finished), and the budgets are planned phase 2 groundwork. S1's fix removed the generic retry hook anyway |
| 3 | Performance (four unproven items: the 1 s retry in type-ahead, the sleep holding a function, bursts within a minute, one Postgres write per request) | Measure in phase 4 when routes use the clients | Rejected for now by the judge | Nothing calls these clients yet; type-ahead searches the local `artists` table first (plan). Check whether type-ahead should skip the retry when wiring it in |
| 4 | Security unproven: upstream text in logs (no length cap or newline stripping) | Revisit if a path from visitor input to that text appears | Noted | No such path found |

## 2026-12-02 · Replacing Last.fm, phase 3: tables keyed by MBID

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Change `artists` / `artist_similar` in place, or add new tables? | New tables `mb_artists` (MBID primary key, name not unique, disambiguation, tags, ListenBrainz listeners, a fetched-at per source) and `mb_artist_similar` (both sides reference `mb_artists`, match scaled 0–1); the Last.fm tables stay for v2 until phase 7 drops them | New tables | In place would break v2's upsert on `name_norm` between phases 3 and 7 and need "rows without an MBID are stale" logic. New tables keep every phase green; decision 3 (let Last.fm rows expire) still holds |
| 2 | What phase 3 covers | Artists, similar lists and listener counts (`server/cache/artists.ts`). Tracks by MBID go to phase 4 with the track choice, tag charts to phase 6 with the blind test control, type-ahead on `mb_artists` to phase 5 | Adopted | Each table arrives with the code that uses it |
| 3 | Similar artists from ListenBrainz arrive with a name only | Store them as `mb_artists` rows without `info_fetched_at` | Adopted | The foreign key needs them, and type-ahead can search them (the plan's "local table first"); a later lookup fills in tags and keeps the row |
| 4 | Writing a few hundred listener counts | One `update … from (values …)` statement instead of one update per artist | Adopted | A candidate list is up to ~300 artists; one round trip instead of 300 |
| 5 | Scaling ListenBrainz scores to 0–1 | Exercise 4 (`docs/exercises/04-scale-scores.md`): `scaleScores` divides by each list's highest score | Done by Claude at my request | Raw scores depend on the seed (Nubya Garcia's best is 376, Jungle's 1242). `Math.max(0, ...scores)` covers both the empty list (`Math.max()` is `-Infinity`) and a highest of 0. The exercise page stays as a reference |

## 2026-12-02 · Learning loop without exercises

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Keep exercises? | — | No more exercises; concept explanations stay (frontend analogies, `docs/concepts.md`, the "after each step" explanation) | My call. CLAUDE.md, the `/review-panel` skill and the judge no longer offer exercises; `docs/exercises/` stays as a record |

## 2026-12-02 · Review of phase 3 (tables keyed by MBID)

`/review-panel` on the uncommitted phase 3 changes with eval-integrity, performance and abstraction-skeptic.

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | E1 (eval-integrity, judged must fix): two requests refreshing the same stale seeds in opposite order deadlock (Postgres 40P01) and one fails | Sort the stale seeds by MBID before the transaction, so every transaction locks them in the same order | Adopted (I asked Claude to fix it) | The reviewer's scenario is now in `artists.db.test.ts`: red 3 of 3 runs without the fix ("deadlock detected"), green 5 of 5 with it. Alternatives: an advisory lock per seed, or retrying on 40P01; the fixed order removes the cause instead |
| 2 | P1 (performance, follow-up): `getSimilarArtists` sends 4 statements per stale seed (24 for 5 seeds) | Batch them into 4 statements for all seeds | Phase 4 | Nothing calls it yet; the app sends at most 3 seeds, and a seed's list is refreshed once in 30 days. Measure on the Recommend path when it's wired, keeping the lock order fixed |
| 3 | Abstraction-skeptic: no findings; unproven items (`getListeners` concurrency, `scaleScores` range, the `similar_mbid` index, waterfalls between lookups) | — | Rejected by the judge | No failing evidence; `getListeners` in opposite order is now a passing test. Pool drift and v2/v3 stats separation get re-checked in phases 4 and 6 |

## 2026-12-02 · Replacing Last.fm, phase 4: recommendations v3

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | How to find a record's song on iTunes | Two steps: the iTunes artist ID, then `lookup?id=…&entity=song` (the artist's songs, most popular first). The ID from MusicBrainz's Apple Music link, else iTunes' artist search by name | Apple link, then name | Searching songs by name finds other artists' songs titled "Jungle". The link is exact (10 of 12 sampled artists have one); the name search has to choose among ten artists called Jungle, so it compares iTunes' genre with the MusicBrainz tags (the US store, whose genres are in English) |
| 2 | Which of the artist's songs | Their own (a lookup also returns songs by others featuring them) with a preview, skipping remixes and live versions unless that's all there is; TW, then US, then JP | Adopted | Decision 4 (iTunes' own order with a feature/remix/live filter). "Live" only counts as a version marker: "Live Forever" is a studio song |
| 3 | How the algorithm tells artists apart | An optional `key` on candidates (`keyOf` = key or nameNorm): v3 sets the MBID, v2 is unchanged. Exclusions match by key or MBID | Adopted | v2 merged by name, which would turn two Steve Lacys into one record. Optional rather than required keeps v2 and its tests untouched until phase 7 deletes v2 |
| 4 | Version label | `v3`, through a `algoVersion` parameter on `recommend()` | Adopted | Same ranking rules, but different similar lists; decision 5 keeps v2 and v3 ratings apart |
| 5 | Tags for choosing the iTunes artist | One batched MusicBrainz lookup for the ten records (cached 30 days), only when waiting for previews; a failure leaves the tags empty | Adopted | Similar artists arrive from ListenBrainz with a name only. Cost is one request per list, and only the 2 in 12 without an Apple link need it |
| 6 | Phase 3 review P1: `getSimilarArtists` sent 4 statements per stale seed | All stale seeds in one transaction of 5 statements: lock the seeds in MBID order (`for no key update`), insert the new artists sorted by MBID, delete, insert, update | Adopted | Locally, 5 seeds × 100 artists went from 50 ms to 34 ms (median of 7), 20 statements to 5; on Neon each saved statement is a round trip. `for update` deadlocked 3 of 3 runs when each seed is in the other's list (the foreign key's "key share" lock waits on it); `no key update` passes. Both cases are tests in `artists.db.test.ts` |

## 2026-12-02 · Review of phase 4 (recommendations v3)

`/review-panel` on the uncommitted phase 4 changes with security-abuse, eval-integrity, performance and abstraction-skeptic.

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | E1 (eval-integrity, judged must fix): when ListenBrainz failed for one stale artist, `getListeners` threw away the cached counts too, so a "mainstream" or "obscure" list came back in similarity order but kept its label, skewing the per-setting Taste Check stats | `getListeners` catches the ListenBrainz error itself: stale artists get null (not stored, so the next request retries), fresh counts stay. The `listenersOrNone` wrapper goes | Adopted (I asked Claude to fix it) | v2's rule: a failed lookup costs only that artist its popularity score. The reviewer's test failed before the fix and passes after; the scenario is now in `recommendations-v3.db.test.ts`, plus a cache-level test in `artists.db.test.ts` |
| 2 | S1 + P2 (follow-up): one cold list can make up to 4 iTunes calls per record (artist search plus TW, US, JP), 40 for 10 records against the site-wide 20 a minute; records past the budget show an error | One batched `lookup?id=a,b,c` per store for the whole list | Before phase 5 wires v3 into the routes | Up to 3 store lookups per record is v2's cost already (decision 4); v3 adds the artist search for the ~2 in 12 artists without an Apple Music link. Nothing calls v3 yet |
| 3 | S2 + P3 (follow-up): the Apple Music link costs one MusicBrainz request per record and isn't kept when iTunes then fails, so retries pay again | Fetch the links in the batched, cached `getArtistsByMbid` call and store them (a schema change) | Phase 5 gate | With iTunes over budget, one IP at 10 lists a minute could spend ~100 MusicBrainz calls a minute, over the site's 60, blocking seed search for everyone |
| 4 | P1: try the stores in parallel instead of in turn | No change | Rejected by the judge | Triples iTunes calls, against S1; budget wins over latency |
| 5 | K1: inline `getPreviewV3`, `listenersOrNone`, `tagsOrNone` | No change (E1's fix removed `listenersOrNone` anyway) | Rejected by the judge | Only −15 lines; `getPreviewV3` mirrors v2's `getPreview`, which `/api/previews` calls, so phase 5 likely gives it a second caller |
| 6 | Unproven: seed and exclude lists of any length, editable Apple Music links, the production MusicBrainz client not yet wired to its budget, v3 rounds in the per-setting stats, control songs telling apart | — | Rejected for now by the judge | No failing evidence. Re-check list limits and the MusicBrainz budget wiring in phase 5, the stats and the control group in phase 6 |

## 2026-12-02 · Replacing Last.fm, phase 5: seeds by MBID

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | What Enter does in the artist input | Take the highlighted suggestion, else the top one; if the search is still running, wait for it. Typing again cancels the wait | Take the top suggestion (my pick of the options) | Every seed then has an MBID, so the recommendations page never has to guess. Free text without a match says "No artist found. Check the spelling." |
| 2 | URL shape | Names and MBIDs side by side, paired by position: `?seed=Jungle&mbid=…&explore=Pond&exploreMbid=…`; a blank MBID keeps a name's place | Paired params (my pick) | The name keeps the link readable and the MBID says which artist. Alternatives: MBIDs only (unreadable links) or `name:mbid` in one value (names can contain any character) |
| 3 | Links from before MBIDs (and By vibe picks, which are still names) | The page searches MusicBrainz for the name and asks which artist it meant, showing each one's disambiguation | Ask which artist (my pick) | Guessing the first match would silently pick the wrong Jungle. An explore level without an MBID ends the path there |
| 4 | Phase 4 review S1 | One iTunes lookup per store for every artist still waiting (`lookupSongs(ids)`), instead of one per artist | Adopted | A cold list now costs at most 3 song lookups plus an artist search for each artist without an Apple Music link (~13 calls, was up to 40) against the site-wide 20 a minute |
| 5 | Phase 4 review S2 | Store each artist's iTunes ID as soon as it is found (`song_fetched_at` says whether the song step finished, migration 0010), so a failed song lookup doesn't pay for the MusicBrainz link again | Adopted, instead of batching the links | Checked with a live request: MusicBrainz's search API (which `getArtistsByMbid` batches through) returns no URL relations, so the links can't be batched. The per-record link request stays (P3), at concurrency 3 |
| 6 | Type-ahead source | One MusicBrainz search per typed text, cached a day, results stored as name-only `mb_artists` rows; ranked exact name first, then ListenBrainz listeners. Keeps the 503 retry | Adopted | MusicBrainz ranks by text match, not popularity. The day cache and the site-wide 60 a minute keep type-ahead within MusicBrainz's 1 request a second |
| 7 | Interim until phase 6 | Taste Check and Stats keep sending seed names to v2; By vibe picks arrive as names and get the "which artist?" step | Adopted | Phase 6 moves the blind test's control group and the agent's tools to the new sources; splitting it keeps this change reviewable |
| 8 | E2E | Seed v3 through fake MusicBrainz, ListenBrainz and iTunes clients (Radiohead's real MBID, its recorded similar names), keep the v2 seed for Taste Check; `addArtist` waits for hydration and up to 15 s for Enter's search | Adopted | The old 1 s retry loop would keep cancelling Enter's wait against the live MusicBrainz search in the smoke run |

## 2026-12-02 · Review of phase 5 (seeds by MBID)

`/review-panel` on the uncommitted phase 5 changes with security-abuse, eval-integrity, a11y, performance and abstraction-skeptic.

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | S1 + S2 (security-abuse, judged must fix): one visitor, inside their own route limits (search 60 a minute; previews 60 artists, each costing a MusicBrainz link lookup), could spend the site's whole MusicBrainz budget (60 a minute) and lock everyone else out of search and uncached lists for the minute | A per-visitor allowance: 15 MusicBrainz requests a minute (a quarter), charged for every request made for that visitor, in front of the site-wide budget (`visitorMusicbrainzFetch`). Over it, search and recommendations answer 429; previews skip the Apple Music link and use iTunes' name search | Per-visitor allowance (my pick, of: lower limits only; a reserved slice for search) | Lower limits alone still let one visitor spend about 38 of 60; a reserved search slice can still be emptied by one fast typist. Now it takes four visitors together. The route clients are built per request for the visitor (`getMusicbrainzClient(visitor)`, `v3Deps(visitor)`); search's day cache charges a miss to whoever caused it and a hit to nobody. Trade-off: a name-search pick made over budget is kept 30 days like a linked one. The reviewer's scenario, rewritten for two visitors, is `musicbrainz-visitor-allowance.db.test.ts` (red before the fix) |
| 2 | A1 (a11y, judged must fix): after picking an artist on "Which X?", focus fell to the page body, because the panel (and its button) is replaced and the next view renders only after its data arrives | Each panel's `h1` shares the `heading` ref with `tabindex="-1"`; choosing or removing an artist sets a flag, and the next different heading to render takes focus | Adopted (I asked Claude to fix it) | Covers the judge's follow-up too (focus after Remove, and landing on "Not enough listening data"). Three tests in `recommendations.test.ts`, red before the fix |
| 3 | P1 + P2 (performance, follow-up): the second preview batch waits for the whole first one (records 4–10 at ~2.85 s instead of ~1.8 s with stand-in latencies), and previews arrive per batch, not per record | Not now | Follow-up | Starting both batches together raises MusicBrainz concurrency, against row 1; phase 4 row 4 already put the budget ahead of latency. Revisit with the allowance in place, starting with emitting already-cached records first |
| 4 | Unproven, rejected by the judge for now: made-up seed MBIDs costing a MusicBrainz call each, `mb_artists` rows from searches never expiring, MusicBrainz names in the reasons prompt (already deferred), retry storms at link concurrency 3, no feedback for Enter with nothing to take, contrast of the disambiguation line, and the Taste Check's interim on v2 names (decision 7 above) | — | Rejected for now | No failing evidence. The per-visitor allowance also bounds the made-up MBID cost. Re-check the Taste Check items in phase 6 |

## 2026-12-02 · Replacing Last.fm, phase 6: Taste Check and By vibe on MBIDs

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Where the Taste Check's control genre comes from | The seeds' top tag, only if it's on MusicBrainz's curated genre list (`server/musicbrainz/genres.json`, 2,228 genres, `pnpm record:genres`) | Only official genres (my pick) | MusicBrainz tags are free-form: "british" or "male vocalists" would make a poor comparison. The list is one request and changes slowly, so it's a recorded file, not a runtime call |
| 2 | The control group's artists | `getGenreChart`: MusicBrainz's tag search (50 artists) ordered by ListenBrainz listeners, cached 30 days in `mb_tag_charts` (migration 0011); empty charts aren't stored. A round draws 6 candidates not among the seeds or records and finds each one's song like a record's | Adopted | MusicBrainz ranks a tag search by match, not popularity. The search also returns each artist's tags, stored as its `mb_artists` info, so the song lookup can choose among same-name iTunes artists |
| 3 | What a round stores | Seeds as lowercased MBIDs, `algo_version` "v3"; stats per setting filter on v3. Old rounds keep their names and "v2" | Adopted | The stats page headlines the newest version, so it switches to v3 once v3 rounds exist; v2's results stay in the per-version table |
| 4 | An old name-only Taste Check link | "Which X?" with a link to the recommendations page, which already asks which artist was meant | Send to the picker (my pick) | One place to choose among same-name artists instead of two |
| 5 | How the By vibe agent names artists | By MBID: every tool result carries name, MBID and (when there is one) disambiguation; `get_artist` and `get_similar_artists` take an MBID (plus a name for the step label); `suggest_artists` takes `[{mbid, why}]`, checked against the MBIDs the run's lookups returned | By MBID (my pick) | A name would bring back the "which Steve Lacy?" question after the agent had already looked the right one up. An MBID the lookups didn't return, or one that isn't an MBID, goes back to the model as an error it can correct |
| 6 | MusicBrainz allowance for the agent and rounds | The agent and the blind-test route use `v3Deps(visitorKey(event))`, so they draw on the same 15-a-minute allowance. A 429 inside the agent fails only that step; the blind-test route answers 429 | Adopted | A round in "wait" mode can need more than 15 MusicBrainz requests when nothing is cached (tags, up to 10 Apple Music links, the chart search, 6 control links); past the allowance the links fall back to iTunes' name search, so the round still completes |
| 7 | Leftovers | `lastfm-artist-search.ts` deleted (its only caller was the agent). `tag-charts.ts` and the rest of Last.fm go in phase 7. The E2E seed is v3 only: Radiohead tagged "rock" (on the genre list) and a six-artist "rock" chart with songs | Adopted | — |

## 2026-12-02 · Review of phase 6 (Taste Check and By vibe on MBIDs)

`/review-panel` on the uncommitted phase 6 changes with security-abuse, eval-integrity, a11y, performance and abstraction-skeptic.

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | E1 + E2 (eval-integrity, judged must fix): control artists were excluded only by MBID. Another MusicBrainz "Nirvana" without an Apple Music link is found by iTunes' name search, which gives the famous one, so a seed's own song could play as a random pick; two same-name chart artists could give the same song twice, which tells the listener both are random picks | `createBlindTest` also drops chart artists named like a seed or a recommended artist (as v2 did); `pickRound` never plays a preview twice in a round, in either group, and never uses any recommended song as a control song | Adopted (I asked Claude to fix the must-fix items) | The name-search fallback is the normal cold-round path (phase 6 decision 6). Deduping in `pickRound` also covers two recommended artists that lead to one iTunes artist. The reviewer's tests are `blind-tests-control.db.test.ts` (fixtures widened so a correct round can still form), plus two `pickRound` unit tests; each fails with its fix reverted |
| 2 | S1 (security-abuse, judged must fix): `mb_tag_charts` was keyed by `tagKey`, which drops punctuation, while MusicBrainz searches the tag literally, so a By vibe lookup for "RB" stored a stray chart that every "r&b" Taste Check round read for 30 days | Key (and search) by the tag trimmed and lowercased | Adopted | MusicBrainz stores tags in lowercase, so lowercasing loses nothing. The column keeps its name `tag_key` (a comment says what it holds) rather than regenerating migration 0011. Test: `genre-chart-key.db.test.ts` |
| 3 | P1 (performance, follow-up): the control branch starts only after the recommendations finish, about 1 s of a cold round with 200 ms fake upstreams | Not now | Follow-up | Only a genre's first round in 30 days; parallel branches share the MusicBrainz budget, so the real saving is smaller. Would need extra candidates filtered afterwards |
| 4 | K1 (abstraction-skeptic, follow-up): `pickTopTag`'s `isGenre` parameter and the Last.fm `NOT_GENRES` list are dead on the v3 path | Not now | Follow-up, with phase 7's Last.fm removal | Readability only; removing the predicate ties the unit tests to `genres.json` |
| 5 | A1 (a11y, follow-up): two By vibe picks with the same name get identical "Remove <name>" buttons | Not now | Follow-up | Rare (the agent would have to pick two same-name artists); fix with `aria-describedby` pointing at each pick's reason |
| 6 | Unproven items (iTunes cost of the fallback, arbitrary agent tags, control genre drifting as charts overwrite `mb_artists.tags`, focus on "Which X?", contrast) | — | Rejected for now | No failing evidence |

## 2026-12-02 · Replacing Last.fm, phase 7: final cleanup

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | The Last.fm-era tables (`artists`, `artist_similar`, `tracks`, `tag_charts`) | Drop them in migration 0012 once no code reads them | Drop them (my pick) | They only cached Last.fm data. Running it on Neon deletes those rows for good, so I run it myself before the deploy, with 0008–0011 |
| 2 | The reasons prompt said the list came from "Last.fm's similar-artist data" | Say ListenBrainz instead, keeping `REASONS_PROMPT_VERSION` | Reword, keep the cache (my pick) | A version bump would rewrite every cached reason at the cost of new Claude calls; the wording is context, not a change in what's asked. I run `pnpm record:reasons` by hand to refresh its fixture |
| 3 | Naming after v2 is gone | `recommendations-v3.ts` becomes `recommendations.ts`, the `…V3` functions lose the suffix, `v3Deps` becomes `musicDeps`, and `ALGO_VERSION` is "v3" (`recommend()` no longer takes a version) | Adopted | One pipeline left, so the suffix said nothing. Stored rounds keep their own "v2" or "v3" |
| 4 | K1 from the phase 6 review | `pickTopTag` checks MusicBrainz's genre list itself; the Last.fm junk list and the `isGenre` option are gone | Adopted | Tests now use real genres from `genres.json` |
| 5 | Fixtures | Radiohead's similar list recorded from ListenBrainz (`similar-radiohead.json`), used by the E2E seed and the algorithm's tests; `record:reasons` runs on MusicBrainz and ListenBrainz with no Last.fm key | Adopted | — |
| 6 | Left for later | iTunes `searchTracks` (only v2 used it) stays with its tests; P1 and A1 from the phase 6 review; a MusicBrainz and ListenBrainz credit on the site itself (today only the README credits sources) | Follow-ups | Not Last.fm code; the site credit is a design change to discuss first |

## 2026-12-02 · Review of phase 7 (final cleanup)

/review-panel on the uncommitted phase 7 change with security-abuse, eval-integrity, performance and abstraction-skeptic. Nothing must be fixed before committing.

| # | Finding | Judge | Decision | Reason |
|---|---|---|---|---|
| 1 | K1: `SeedNotFoundError.suggestions` is always `[]`, left from the deleted Last.fm typo suggestions | Follow-up | Fixed: the field, the 404's `data.suggestions` and the test mocks are gone | A seed MBID comes from type-ahead, so there's no typo to correct; no page read it |
| 2 | Two wrong comments: `streamPreviews` pointed at itself, and the `previews` rate limit said unknown artists cost a lookup (they cost nothing; uncached songs do) | Follow-up | Fixed | — |
| 3 | P1: on a cold cache `getPreviews` waits for the MusicBrainz tag batch before the Apple Music link lookups (930 ms vs about 600 ms with 300 ms fake latency) | Follow-up | Later, with the other preview-latency follow-up (phase 5 review, row 3) | Already there before this change. The fix: fetch tags only for artists with no link. Real MusicBrainz pacing makes the saving smaller, so measure it then |
| 4 | K2: inline `tagsOrNone` | Rejected | Keep | Decided in the phase 4 review, and the P1 fix keeps the tag fetch as its own step |
| 5 | Unproven: one cached-song query per card, `getListeners` in sequence, bundle and headers not checked; one flaky blind-test db run | Rejected | — | Not measured or not reproduced (the flaky run passed 5 reruns; reviewers shared `music_test`) |

## 2026-12-02 · Replacing Last.fm, phase 8: deploy

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Another whole-branch review before shipping | Not needed: phases 1–7 each went through `/review-panel` | Adopted | Full checks passed again on 003f7fa (598 tests, 5 E2E) |
| 2 | How the branch reaches `main` | Fast-forward push, as before, or a PR so CI runs on GitHub first | PR (my pick): ellenchialin/music-recs#1, merged as 5e3c756 | I ran migrations 0008–0012 on Neon by hand just before |
| 3 | The first smoke run after the deploy failed on desktop: whole flow 10.76 s (poor > 10 s), records → first preview 2.33 s | It ran on empty `mb_*` tables, so every lookup was cold; rerun to tell a cold start from a slow site | Reran it (workflow_dispatch): passed on both, first preview 0.01–0.03 s, whole flow 5.07 s desktop and 7.07 s phone (needs improvement, not poor) | Only the first visitor after a deploy with empty tables pays the cold path. That cold path is P1 from the phase 7 review (tags before the link lookups), still a follow-up |

## 2026-12-02 · Requests sent twice after a 429

On the live site a list that hit a rate limit showed `search` and `recommendations` twice each in the network log, both 429.

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Why twice | ofetch (behind Nuxt's `$fetch` and `useFetch`) retries a failed GET once, immediately, for 408, 409, 425, 429 and 5xx | — | Retrying a 429 at once can only fail again, and it uses up the visitor's limit twice as fast |
| 2 | Fix | `useApiFetch` turns retry off (client and SSR), and every GET to our API goes through it (type-ahead, Taste Check stats); `/stats` passes `retry: 0` to `useFetch` | Adopted | Each failure already has its own Try again. The server retries MusicBrainz's 503 itself, so a client retry would only spend more of the budget. Tests: one request per 429 on the recommendations page and in the type-ahead |
| 3 | Why the 429 at all | Most likely MusicBrainz's per-visitor allowance (15 a minute): right after the deploy the `mb_*` tables were empty, so one page's previews cost a link lookup per record, and the next search and list went over | Open question for the user | Fades as the cache fills; changing the allowance is a cost and abuse decision |

Review (/review-panel with security-abuse, eval-integrity, performance, a11y): nothing proven, so no judge. security-abuse also noted that `/api/reasons` is a GET, so before this change a failed reasons stream could have been asked for twice (a second LLM call); it now goes out once. Unproven trade-off (performance): a passing 5xx on a GET now needs the visitor's Try again instead of a silent retry.

## 2026-12-02 · A dropped connection answered 500

Live, `/api/recommendations` for Kendrick Lamar answered 500 once. Vercel's log: `[unhandled] TypeError: fetch failed`, cause `read ECONNRESET`. A reload worked.

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Why 500, not 502 | The MusicBrainz and ListenBrainz clients only turned *responses* into their own errors. A dropped connection makes fetch reject with a bare `TypeError`, which the route didn't recognize | — | — |
| 2 | Fix | Both clients turn a rejected fetch into their own error (status 0, the cause in the message), so the route answers 502 and logs it; the budget's own "over budget" error passes through unchanged | Adopted | The visitor sees the same "Music data is unavailable", but the log names the upstream and the cause |
| 3 | Recover instead of failing | The budgeted fetch resends a request once, at once, when its connection drops (charged to the budget, like the 503 retry) | Adopted | ECONNRESET usually means a pooled connection the other side had already closed; a fresh one works. Tests: one resend, then a `MusicbrainzError` with status 0 |
| 4 | iTunes | Its client has the same gap. Previews already catch any error per card, so not touched now | Follow-up | Check whether the Taste Check's control songs can still 500 on a dropped iTunes connection |

Review (/review-panel with security-abuse, performance): nothing proven, so no judge. security-abuse checked that a resend is charged to the site budget and refused once it's spent, that "over budget" errors are neither resent nor rewrapped, and that the cause reaches only the log. Unproven, noted by both: a connect timeout (about 10 s) is a `TypeError` too, so it is resent and the visitor waits about twice as long when MusicBrainz is unreachable; and one unit of a visitor's MusicBrainz allowance can now send up to 3 requests (drop, 503, retry) against the site's 60 a minute. Possible hardening if either shows up: resend only fast failures (ECONNRESET), and charge the visitor's allowance per request sent.

## 2026-12-02 · MusicBrainz busy: 502 on a second list

Live, a second list within a minute (Jungle) answered 502. Vercel's log: `Upstream failed (MusicbrainzError, HTTP 503): artist lookup: … currently busy`. MusicBrainz allows one request a second per IP (shared on Vercel), and the previous page's previews were still sending link lookups three at a time, plus a tag batch.

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Show 5 records instead of 10 | Not needed: it halves a cold page's MusicBrainz requests, but the cache makes warm pages free anyway; it shrinks the Taste Check's pool and would change v3's numbers on `/stats`. Loading previews near the record on screen saves the same requests and keeps 10 | Keep 10 (my pick) | — |
| 2 | Seed lookup fails | When MusicBrainz is busy or unreachable, build the list from the seed's stored row (type-ahead and similar lists store names); fail only if a seed was never stored | Adopted | The similar list comes from ListenBrainz; only the seed's tags may be missing. Tests: list from the stored seed on 503, still an error for a seed never stored |
| 3 | Previews | Fetch only the pending previews within two records of the one on screen, and the next as the visitor moves on (`PREVIEW_REACH = 2`) | Adopted | A cold page asks MusicBrainz for 3 links up front instead of 10; flipping fetches one more at a time, well under one a second |
| 4 | Tags for previews | Ask MusicBrainz for an artist's tags only when it has no Apple Music link (P1 from the phase 7 review), instead of a batch for the whole page | Adopted | With previews fetched as the visitor flips, a tag batch per request would add a MusicBrainz call each time; most artists have a link, so most requests now make one call instead of two |

Review (/review-panel with performance, a11y, eval-integrity): nothing proven, so no judge. eval-integrity: the seed fallback can't reach the Taste Check's control genre, since `createBlindTest` looks the seeds up again (comment there updated); control candidates keep their chart tags, so both groups find iTunes artists as before. Unproven (performance): a quick flip can open a second `/api/previews` stream while the first is still running, and three linkless artists now cost three tag requests instead of one batch. If either shows up, chain the next batch after the current one.

## 2026-12-02 · See-through covers

Live, some covers in the crate were see-through: the record behind showed, with no default cover. The plum default (the artist's initial) was drawn only when a card had no cover URL. A card with a URL drew only its images, and an image paints nothing until its file arrives (a cold iTunes size can take a while) and nothing at all if it fails. Previews now arrive as the visitor flips, so more covers switch from "pending" to a URL while on screen.

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Fix | Always draw the default cover underneath; the images cover it once they paint. A 1×1 fill that fails to load turns transparent (keeping its alt for screen readers) so the default shows | Adopted | Tests: the default is under a cover that's still loading; a failed image stops covering it. Not reproduced live (the cache was warm by then) |

Review (/review-panel with a11y, performance): nothing proven, so no judge. a11y checked that the default cover is `aria-hidden`, the cover keeps its alt, and the initial's contrast on plum is well above AA. Unproven: after a failed image, a screen reader still announces "Album cover for … by …" while only the initial shows (giving the failed image `alt=""` would end that); and a failed 300 or 600 px image leaves the blurry 1×1 fill, which is visual only.

## 2026-12-08 · The weekly smoke run reports budgets instead of failing

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | The weekly run on 2026-12-07 failed (desktop, Bonobo): records → first preview 2.85 s, whole flow 12.49 s. Remove the smoke test? | Server-Timing in the trace: the database was fast (first query 4–12 ms, so the Neon wake fix holds); search, recommendations and previews spent their time on MusicBrainz and iTunes for an uncached artist. That's the known cold preview path (phase 5 review row 3, phase 7 row 3), still a follow-up. Keep the test: every failure so far found something real (Neon wake, the preview burst after deploys, `waitUntil` never running), none of which unit, E2E or local runs can see | Keep it; the weekly run only reports (my pick) | Alternatives: fix the cold preview path (real visitor gain, larger change; still open) or remove the test (no more noise, but nothing would catch a production-only failure like `waitUntil` again) |
| 2 | How | `checkBudgets` in `tests/smoke/budgets.ts`: with `SMOKE_REPORT_ONLY=1` no phase fails the test; phases over their poor threshold go into the run summary and a GitHub warning instead. `smoke.yml` sets it on the schedule only, and the schedule keeps its report and trace (`trace: "on"`). A broken flow (a timeout, no records) still fails | Adopted | Runs after a deploy still fail on budgets: that's when a change made the site slower and someone is there to act |

## 2026-12-09 · A real backend: NestJS as a worker, Collections in Nitro

Junior full-stack listings ask for NestJS/Express with a layered API and OpenAPI, migrations and index design, integration tests, and Redis or Mongo with a SQL vs NoSQL rationale. The plan is in parts, each explained and committed on its own.

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Framework | A separate NestJS service (modules, controllers, services, repositories, `@nestjs/swagger`) beside Nitro, rather than only adding OpenAPI to Nitro or moving every route to Nest | Adopted | NestJS is the listed skill; moving everything would break the finished E2E, smoke and deployment |
| 2 | Auth | Email and password with JWT, an admin API key, or OAuth | None for now (my call) | SPEC keeps accounts out of scope and stores nothing beyond the anonymous ID |
| 3 | SQL vs NoSQL | Redis (cache, leaderboard, queue) rather than Mongo or both | Redis | The data is relational and needs transactions, so Mongo would be a feature looking for a problem |
| 4 | What Nest does | First plan: Collections CRUD in Nest. Revised after Part 1: that duplicated Nitro's cookie, CSRF, rate limits, env parsing and deployment, and "why two backends?" would have no answer. Split by runtime instead: Nest is a long-running worker for what serverless can't do (a queue that calls MusicBrainz at 1 request a second, cache warming, stale refreshes, trending); Nitro stays the only public API, and Collections go there | Nest as a worker, Collections in Nitro | Each technology answers a problem this project has: MusicBrainz calls made while a visitor waits (the cold preview path, still open since 2026-12-08), and Nitro routes checked only with curl |
| 5 | How Nitro hands work to the worker | Nitro writes a row to Postgres; the worker polls and enqueues. Nitro never talks to Redis | Adopted | No Redis client on Vercel, and the handoff survives a Redis flush |

## 2026-12-09 · Part 2a: the collections schema

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | What identifies a saved song, and where its data comes from | The client sends only the artist's MBID; the server copies title, preview, cover and iTunes ID from `mb_artist_songs`. Primary key `(collection_id, itunes_id)` instead of a separate id | Adopted | A client can't inject titles or URLs that other visitors see in trending; the primary key is also the duplicate rule and the FK's index |
| 2 | FK from saved songs to `mb_artists` | None: saved songs are a copy | Adopted | Cache rows may be refreshed or deleted; a visitor's saved songs may not |
| 3 | Indexes | No index beyond the unique ones: each FK and each query is served by a unique index's leading column. Measured on 1M songs (concepts.md §24): 0.06 vs 4.8 ms, 0.15 vs 31.7 ms, cascade 0.13 vs 4.3 ms | Adopted | Every index slows writes; at most 50 collections per visitor make the remaining Sort trivial |
| 4 | Index `blind_tests (visitor_id)` (seen missing while exploring) | Not now: the app never deletes visitors and every query uses the primary key | Adopted | Add it with a "delete my data" route |
| 5 | Reordering with a unique `(collection_id, position)` | drizzle can't declare a deferrable constraint, so reordering moves positions out of the way first (+1000, safe with at most 500 songs), then sets the new ones, in one transaction | To build in Part 2b | Keeps the constraint without hand-editing a migration |

## 2026-12-09 · Collections limits: one list, 20 songs

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | How many lists and songs | 50 lists per visitor and 500 songs per list, with the song cap in the database (positions 0–499) | One list per visitor, at most 20 songs (my call); raise later | Collections are for practice, not a feature to scale yet |
| 2 | Where the limits live | In the database, so they hold for simultaneous requests without locks: unique `visitor_id` (replaces the unique `(visitor_id, lower(name))`, which one list makes pointless) and `check (position between 0 and 19)` with the existing unique position. Migration 0014, since 0013 is committed | Adopted | "Count, then insert" lets two requests both see 19 and both insert |
| 3 | Keep a `collections` table for one list | Yes | Adopted | Raising the limit later is a constraint change in a new migration, not reshaping saved songs |
| 4 | Reordering (supersedes Part 2a row 5) | The +1000 trick breaks the 0–19 check. Instead, delete the collection's songs and insert them in the new order, in one transaction: at most 20 rows | To build in Part 2b | |

## 2026-12-09 · Part 2b: the collections service

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Two saves at once | `SELECT … FOR UPDATE` on the visitor's collection row; the constraints stay the guarantee | Adopted | Without it, two saves pick the same position and one fails although there's room (shown by removing the lock: the test fails with a 23505 on `collection_items_position`) |
| 2 | Saving a song already saved, removing one that isn't | Succeed and change nothing (idempotent) | Adopted | Retries and double clicks are normal; an error would tell the visitor something false |
| 3 | Closing the gap after a removal | Delete and insert the collection's songs again in one transaction, copying `added_at` | Adopted | Shifting positions in place collides with the unique position row by row |
| 4 | Creating the collection | On the first save, named "Saved"; reading never creates it | Adopted | One list per visitor, so there's nothing to name yet; GET stays safe |
| 5 | The concurrency test that passed without the lock | Start from a collection with one song: an empty one made the second request wait on the unique `visitor_id`, which hid the missing lock | Adopted | A test is only evidence if it fails when the code is wrong |

## 2026-12-09 · Part 2c: collection routes and their integration tests

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Where route integration tests run | A Playwright `api` project (plain HTTP, no browser) against the E2E build and seed, instead of `@nuxt/test-utils` in Vitest | Adopted | The build, seeded database and blocked outside world already exist; a second build inside `pnpm test` would slow every run |
| 2 | Path shape | Singular `/api/collection` (one list per visitor, found by the cookie); `/api/collections/:id` when more lists are allowed | Adopted | No ID that the client could swap for someone else's |
| 3 | Status for an artist with no cached song | 422, as the blind test answers for "not enough songs with previews" (2b had said 404) | Adopted | The request is valid; the data to fulfil it isn't there |
| 4 | Rate limit | `collection`, 60 a minute per address, shared by reads and writes | Adopted | Database only, but writes feed trending later |
| 5 | The E2E seed gave every artist's song iTunes ID `i + 1` within a lookup | One ID per artist (`artistId * 1000 + 1`) | Adopted | Saved songs are keyed by iTunes ID; repeated IDs made different songs look already saved |

## 2026-12-09 · Part 2c revised: a Save/Saved toggle, no reordering

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | The UI is one Save/Saved toggle, like follow/unfollow (my call). One toggle route or two? | Two methods on one URL: `PUT` and `DELETE /api/collection/songs/:artistMbid`, as GitHub does for following and stars | Adopted | A toggle isn't idempotent: a retried save would unsave. The button knows the intended state, so it sends it |
| 2 | What the URL names | The artist's MBID, for both: a card has no iTunes ID. One song per artist per collection, as a constraint (migration 0015). Saving an artist whose cached song changed keeps the first song | Adopted | Unsave by iTunes ID was impossible from a card; one song per artist keeps the button's state unambiguous |
| 3 | Reordering (built in 2b/2c) | Remove the route, `reorderSongs` and `InvalidOrderError`: no UI offers it (supersedes the reorder rows of 2026-12-09 limits and Part 2b) | Removed (my call) | Unused write code is maintenance and attack surface; songs stay in the order they were saved |
| 4 | Fast save/unsave clicks | The page sends a card's next request only after the previous one answers | Part 7 | Requests can arrive out of order; the server applies them as they arrive |

## 2026-12-09 · Review of the backend work so far (ffc2769..HEAD)

/review-panel with security-abuse, performance and abstraction-skeptic; the judge reran the evidence.

| # | Finding | Ruling | What happened |
|---|---|---|---|
| S1 | The collection routes used the nil UUID as "no visitor", but a client can send it as its cookie: songs saved under it showed to every cookieless visitor, who could also remove them | Must fix | Fixed: no cookie → an empty answer without a query, and no stand-in ID anywhere. The attack is an integration test (red before, green after) |
| P1 | Saving takes about 10 sequential statements, removing 7, reading 3 | Follow-up | Measure once the Save button exists (Part 7); batch only if it feels slow |
| K2 | `rewrite()` has one caller after reordering was removed | Follow-up | With P1, which rewrites the same function |
| K1 | Fold Nest's `HealthService` into its controller | Rejected | The worker's controller/service split is the template on purpose (this log, 2026-12-09) |

## 2026-12-10 · Part 3a: an OpenAPI document for the Nitro API

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | How to describe the routes | Not Nitro's `defineRouteMeta` (the plan's idea): it reads its argument as a literal at build time, so imported zod schemas come out empty. Instead, the shapes go in `server/contracts/`; the routes validate with them, `server/openapi/document.ts` builds the document from them | Adopted | One description per shape; a second copy in JSON Schema would drift |
| 2 | How to keep the document honest | API tests parse real answers with the contract's strict schemas; a unit test checks every file in `server/api/` is documented and the document is valid OpenAPI 3.1 (`@readme/openapi-parser`, dev only) | Adopted | Types can't catch an extra field; a real answer can |
| 3 | Where the document lives | `public/openapi.json`: a committed file snapshot, served as a static file | Adopted | No route, no rate limit, nothing to run; CI fails when it is stale |
| 4 | OpenAPI version | 3.1, which is plain JSON Schema, what zod emits (3.2 since Part 3b) | Adopted | The worker stays on 3.0 because Nest's Swagger module writes 3.0 |
| 5 | Scope | Part 3a: the builder and the three collection routes. Part 3b: the other nine, listed in the test | Adopted | One part at a time |

## 2026-12-10 · Part 3b: the other nine routes in the OpenAPI document

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | How to describe the three Server-Sent Events streams | OpenAPI 3.2's `itemSchema`: each item is one event, `{ event, data }`, with `contentSchema` for the JSON in data. In zod, a stream's contract maps event names to schemas | Adopted | 3.1 can only say "text/event-stream"; the validator checks 3.2 for real (it rejects an invalid 3.2 document) |
| 2 | Where every route's schemas live | `server/contracts/`: `services/recommendations-query.ts` moves there (as `contracts/recommendations.ts`), with `describeRequest` and the schemas that were inline in route files | Adopted | One place to look for what the API takes and answers |
| 3 | Keep `shared/types/` next to the zod contracts? | Keep them: the pages import them. The API contract tests catch drift between the two at runtime, since the strict schemas reject anything the server sends that they don't name | Adopted | Deriving the shared types from zod would touch every page; a type-equality test is the next step if they drift |
| 4 | Contract tests for routes that need Claude or MusicBrainz | Check what the E2E build can really answer: the reasons and vibe streams stop with `off`, the MusicBrainz search answers 502. The search's 200 shares the schema checked through `/api/artists/known` | Adopted | Tests never call the real APIs or Claude |
| 5 | The new Taste Check contract test broke the browser Taste Check test | Its round rated 5, 3, 1 into everyone's stats while the browser test, running alongside, expected both averages at 4.0. The API test now rates 4, 4, 4, which leaves the averages where they were in either order | Adopted | Tests that share one database share its totals: a parallel test may only add what can't change them |

## 2026-12-10 · Part 4a: Redis and the MusicBrainz queue in the worker

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Scope of Part 4 | 4a: Redis, the `musicbrainz` queue (rate limit, retries, deduplication) and one job, `warm-artist`. 4b: Nitro hands work to the worker through a Postgres table, and a repeatable job refreshes stale cache rows | Adopted | One part at a time |
| 2 | What one job does | Looks up one artist (`getArtistsByMbid` for one MBID): one MusicBrainz request at most | Adopted | The limiter counts jobs, so a job that made several requests would break "one a second" |
| 3 | Budget for the worker's calls | Not the site-wide budget in `external-budget.ts`: the worker has its own IP, and the queue's limiter keeps it at one a second | Adopted | MusicBrainz limits per IP; the budget exists because Vercel's IPs are shared |
| 4 | Which failures are retried | No connection, 429 and 5xx: up to 5 tries, 1–8 s apart. Anything else fails at once (`UnrecoverableError`) | Adopted | A 400 fails the same way every time |
| 5 | Redis port and test isolation | 127.0.0.1:6380 (like Postgres on 5434); tests use Redis database 1 and empty the queue before each test; `REDIS_URL` defaults to the container, so dev needs no `.env` change | Adopted | Dev jobs in database 0 survive the tests |
| 6 | Seen against the real MusicBrainz | Five artists queued at once: MusicBrainz answered 503 "busy" four times; the jobs waited 1, 2, 4 s and all succeeded, never less than a second apart | Recorded | The retries were built for exactly this |

## 2026-12-10 · Part 4b: handing work to the worker, and refreshing stale artists

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | When Nitro asks the worker for something | When MusicBrainz is busy and a recommendation falls back to a stored seed: the seed's MusicBrainz data is looked up later. The other places that call MusicBrainz while a visitor waits (Apple Music links, reasons' tags, search) are left for now | Adopted | The busy path is where work is lost today; one caller keeps the change small |
| 2 | How Nitro tells the worker | A Postgres table, `artist_warm_requests` (one row per artist, foreign key to `mb_artists`), drained every 10 s in one transaction: lock with `SKIP LOCKED`, queue, delete | Adopted | Vercel needs no Redis client; requests survive the worker being down; a Redis failure rolls the hand-off back |
| 3 | Timed jobs | BullMQ job schedulers in their own `maintenance` queue, registered in `main.ts`: drain every 10 s, refresh-stale every hour | Adopted | One schedule however many workers run; tests build the app without starting them |
| 4 | What refresh-stale covers | MusicBrainz data (name, tags) over 30 days old, 60 artists an hour, oldest first. Not artists never looked up; not ListenBrainz or iTunes data | Adopted | The MusicBrainz queue is the one this part built; the rest can follow the same pattern |
| 5 | The limiter test failed once in nine runs: 985 ms between two requests | Widen the limiter window to 1.1 s and require at least 1000 ms in the test | Adopted | The window starts a few milliseconds before the request leaves; MusicBrainz would have seen two requests within a second |
| 6 | Running the worker filled Redis with finished rounds (one every 10 s) | `removeOnComplete` on the schedules' jobs, the last 100 failures kept; a test checks the schedules carry it | Adopted | 8,640 jobs a day in memory otherwise |
| 7 | A failed `warm-artist` job stays 7 days under its job ID, so the same artist can't be queued again until then | Accepted for now | Recorded | A 400 should not be retried; for five 503s in a row, refresh-stale or a later visitor tries again after it expires |

## 2026-12-10 · Review of Part 4 (`/review-panel 7f7ddec..HEAD`)

Reviewers: performance, eval-integrity, abstraction-skeptic, security-abuse; ruled by judge.

| # | Finding | Ruling | Action |
|---|---|---|---|
| S2 | refresh-stale takes the 60 oldest artists; one MusicBrainz no longer returns (merged or deleted: a lookup answers 200 with no match, or under its new MBID) wrote nothing, stayed the oldest, and took a slot every hour forever, so real stale artists were never reached | Must fix | Fixed. The `warm-artist` job marks such an artist as looked up now and keeps its stored data, so the refresh moves on and asks again in 30 days. Side effect: for those 30 days a visitor's lookup finds the stored row instead of "artist not found". The reviewer's test is in `api/test/maintenance.int.test.ts` (three rounds: 60, 60, 60 before; 60, 1, 0 after) |
| S1 | The 10-second drain opens a transaction even when the table is empty, so Neon never scales to zero (the 2026-11 log rejected a keep-warm cron for this) | Follow-up | Deferred to deployment (Part 6), by decision: drain less often than Neon's 5-minute window, drain in the hourly round, or have Nitro signal the worker. Must be settled before the worker points at Neon |
| K1 | `musicbrainz.module.ts` and `maintenance.module.ts` re-exported names from their `*.queue.ts` files; nothing needed it | Follow-up | Fixed now: importers use the `*.queue.ts` files |
| — | Six unproven items (an extra write on the fallback path, backlog delay, a failing hand-off write aborting a round, shared `music_test`, a transaction held open while Redis hangs, failed jobs blocking the refresh for 7 days) | Rejected: no evidence | None; the judge expects S2's fix to cover the last one |

## 2026-12-10 · Part 5a: trending in SQL

| # | Question | Claude's suggestion | Decision | Reason |
|---|---|---|---|---|
| 1 | Scope of Part 5 | 5a: the SQL query, its index and its route, measured. 5b: compare a cached answer, a worker-filled table and a Redis sorted set; the search cache comes up there too | Adopted | One part at a time |
| 2 | What trending counts | Saves in the last 7 days that are still saved; each visitor once per song (the schema guarantees it); at least 2 visitors; top 10; ties to the most recent save, then the iTunes ID | Adopted | One visitor alone can't put a song on the list; a stable order between requests |
| 3 | Which copy of a song to show | The latest save's title, preview and cover | Adopted | The song cache may refresh between saves |
| 4 | Index | `collection_items (added_at)`: 1,550 pages instead of 14,372 at a million rows. Not `(added_at, itunes_id)`: the query needs each row's title anyway, so no index-only scan. (The 60 ms first logged was the benchmark's one-aggregate query; the route's five aggregates take about 86–117 ms with the index and 104–122 ms without, review P1) | Adopted | Measured; the gain depends on rows arriving in time order, which they do |
| 5 | Route | `GET /api/trending`, its own rate limit (30 a minute), contract in `server/contracts/trending.ts`, in the OpenAPI document | Adopted | Same pattern as every route |
| 6 | The bench seed gave every collection the same ten songs | A lateral subquery calling `random()` without referring to the outer row was cached per `n` (Memoize). `random()` moved to the select list; the seed has a version, so old benches reseed | Fixed | The first trending numbers were measuring ten songs |
| 7 | "One collection's songs" without its indexes measured 0.035 ms | The script dropped the primary key and the position constraint but not `collection_items_artist` (0015), which also starts with `collection_id`. Now drops all three: 0.3 ms with, 64 ms without | Fixed | The "without" plan still had an index |
| 8 | Abuse: a script with fresh cookies can save one song from many "visitors" | First left to the `collection` limit; the review showed that bound let one address take #1 in about a second (S1 below) | Replaced by the review's fix | Measured, not assumed |

## 2026-12-10 · Review of Part 5a (`/review-panel`, the uncommitted trending change)

Reviewers: security-abuse, performance, abstraction-skeptic, eval-integrity; ruled by judge.

| # | Finding | Ruling | Action |
|---|---|---|---|
| S1 | A save without a cookie makes a new visitor, and trending counted every save: 30 cookieless PUTs from one address put a song at #1 with 31 saves in about a second | Must fix | Fixed with two rules, chosen together: (1) a save counts only if its visitor was created at least a day before it (`visitors.created_at`, nothing new stored), so fresh cookies can't stuff the list; (2) a new `newVisitor` limit, 20 an hour per address, on saves that make a visitor, so one address can set aside at most 480 a day to age. Tests: `trending.db.test.ts` (five new visitors don't count) and `tests/api/new-visitors.limits.api.spec.ts` (20 pass, then 429, and the song isn't listed). That file runs in its own Playwright project after the api files, which reset the shared per-address counts. Limit kept: someone with many addresses can still age a crowd; without accounts that is the floor |
| P1 | The route's query (five ordered aggregates) takes about 86–117 ms, spills its sort to disk, and recomputes on every request; the log said 60 ms from a one-aggregate benchmark | Follow-up | Row 4 above corrected. Before Part 5b compares caching options, the bench measures the route's real query (now with the visitors join), or a `distinct on` rewrite |
| K1 | `TrendingSong` duplicates the zod contract | Rejected | Same pattern as `SavedSong` in `collections.ts`; no service uses `z.infer` |
| — | Unproven: cold start and HTTP latency, bundle, a planner switch on a young table, Neon load from repeated reads, `lastSavedAt` precision, `http:` URLs | Rejected: no evidence | None |

## 2026-12-10 · Part 5b: trending, cheaper

| # | Question | Decision | Status | Why |
|---|---|---|---|---|
| 1 | Measure the route's real query (review P1) | The bench now runs `trendingQuery` itself. With the day-old rule's visitors join it took 391 ms, reading every visitor and collection, and growing with the site's age | Done | The earlier 60 ms came from a copy with one aggregate |
| 2 | Keep the day-old rule (review S1, rule 1)? | Removed. Keeping it fast needed the visitor's creation time copied onto each save, with three migrations. The `newVisitor` limit stays: 20 new visitors an hour per address, which also stops filling the database | Adopted | Side project, few users; the list can only show real songs from the server's cache, so stuffing it costs us little. Rule 1 and its cost are recorded here if abuse appears |
| 3 | Query shape | Count first, then the latest copy of the ten winners only (`lateral`), instead of five `array_agg` over every song in the window: about 30–37 ms instead of about 110 at a million saves, no sort spilled to disk | Adopted | Measured |
| 4 | Recompute once a minute: CDN, a worker's snapshot table, or a Redis sorted set | CDN: `public, max-age=0, s-maxage=60, stale-while-revalidate=300`, set in the handler on success only (a test checks a 429 isn't cached) | Adopted | One header does what the snapshot table would, without a table, a schedule or waiting for the worker's deployment; Redis pays off with many writes and a live order, neither true here |
| 5 | Move the search cache (Nitro's in-memory `defineCachedFunction`) to Redis or the CDN | Neither yet | Deferred | No measured problem: a cold instance repeats a MusicBrainz call at most. A CDN header for search would need a successful search in the API tests, which point MusicBrainz at a closed port; revisit with Part 6's deployment if misses show up |

## 2026-12-10 · Part 5c: the worker's queue moves from Redis to Postgres

| # | Question | Decision | Status | Why |
|---|---|---|---|---|
| 1 | Is Redis still needed? | No: its only use was BullMQ, behind a Postgres table that was already a queue. Measured an idle worker at about 1,100 Redis commands in two minutes (about 24 million a month), from the 10-second hand-over | Adopted | One worker, one outside API at one request a second, few visitors: none of what Redis is good at (many processes sharing a limit, high job rates). It cost a service in Docker, CI and production, and per-command pricing while idle |
| 2 | Replacement | `artist_warm_requests` is the queue: `attempts` and `run_after` columns (migration 0018), one loop taking the oldest due row with `for update skip locked`, 1.1 s between lookups, backoff 2–16 s, five tries; the hourly refresh inserts rows | Adopted | Same behavior as the BullMQ version, covered by the same tests rewritten for the table |
| 3 | Pace across processes | Kept in the process: run one worker | Adopted | A shared limit across processes was BullMQ's real advantage; the deployment has one worker. Revisit only with several |
| 4 | Polling every 10 s while idle keeps a hosted database awake (Part 4 review S1) | Unchanged: still Part 6's decision | Open | Polling Postgres happened with Redis too (the hand-over round) |

## 2026-12-10 · Review of Part 5c (`/review-panel`, the uncommitted Redis → Postgres change)

Reviewers: security-abuse, performance, abstraction-skeptic, eval-integrity; ruled by judge.

| # | Finding | Ruling | Action |
|---|---|---|---|
| S1 | Giving up on an artist deleted its row and left `info_fetched_at` alone, so it stayed the oldest stale artist and the hourly refresh asked MusicBrainz again every round: 24 calls in 24 hours for one artist answering 400. BullMQ had kept the failed job a week, which blocked this, so row 2 above ("same behavior") wasn't true | Must fix | Fixed: giving up marks the artist as looked up, as the no-match branch does, so it waits 30 days. Test in `api/test/warm-queue.int.test.ts` (24 → 1 call) |
| S2 | `warmNext` keeps its transaction and row lock open for the whole MusicBrainz call (an `idle in transaction` connection while waiting), and the MusicBrainz client has no fetch timeout, so a hung call stalls the loop | Follow-up | With Part 6's Neon decision: claim the row by moving `run_after` (a lease), commit, call MusicBrainz, then settle it; add `AbortSignal.timeout` to the client. Worker-only: one connection of 10, no visitor path |
| K1 | `WarmModule` has one provider and one importer | Rejected | One module per feature, like `DbModule` and `HealthModule` |
| — | Unproven: two workers doubling the pace (row 3 accepts one worker), no index for the poll query (a few hundred rows), cache writes outside the transaction (idempotent, as before) | Rejected | None |

## 2026-12-10 · Part 6 replaced: no worker at all

| # | Question | Decision | Status | Why |
|---|---|---|---|---|
| 1 | Where to host the worker (Render, Fly.io, a GitHub Actions schedule) | None: `api/` is deleted (NestJS, its tests, `api/openapi.json`, the CI job, the pnpm workspace) | Adopted | Both its jobs fall back to the read-through cache Nitro already has: a busy seed is looked up again by the next request that reads it (new test in `recommendations.db.test.ts`), and stale artists are refreshed when read. Idle polling would also have kept Neon awake (about 182 CU-hours a month against the free plan's 100) |
| 2 | Rate limiting MusicBrainz without the worker | The existing site-wide budget in Postgres (`external-budget.ts`) | Adopted | It already capped every Nitro call; the worker never was the only guard |
| 3 | `artist_warm_requests` | Dropped (migration 0019), with `requestArtistWarm` | Adopted | Nothing writes or reads it any more |
| 4 | Portfolio cost | NestJS is no longer in the deployed stack; its code stays in git history and concepts sections 23, 28, 29, 31 | Accepted by the user | A side project's simplicity first; the path (built, measured, removed) is the story |
| 5 | Part 4 review S1 (polling keeps Neon awake) and Part 5c review S2 (transaction held during the MusicBrainz call) | Closed: the code they were about is gone | Closed | — |
| 6 | When to bring background work back | Only for a measured problem; `waitUntil` or a daily Vercel Cron before any new service | Recorded | — |

## 2026-12-14 · Part 7: Save, the saved songs page and trending on screen

Backend plan from here (job-skills gap check, 2026-12-14): only what the project was missing anyway. Part 7 puts the finished collection and trending APIs on screen, Part 8 adds HTTP tests for the Taste Check's rules, Part 9 rewrites the README. Not doing: MongoDB, Express/NestJS or a separate API service, auth, a Swagger UI page.

| # | Question | Decision | Status | Why |
|---|---|---|---|---|
| 1 | Where the saved songs and trending live | First one page, `/collection`, with trending below the saved songs. Then split: `/trending` is its own page, linked from home | Changed by the user | Saved songs are "mine", trending is discovery; on one page they read as one kind of list. Home is where discovery starts |
| 1b | The home link to `/trending` | "This week's top saves →" at the far right of the mode switch's row (`justify-between`), only when the list has songs; fetched in the browser like the page | Chosen by the user (placement), adopted (condition) | Pushed apart and worded as a destination, it doesn't read as a third mode; hidden while empty, it never leads to "Nothing yet" |
| 2 | How visitors find it without a nav bar | "Saved (n) →" in the recommendations header, where Save is; on the home page "Your saved songs (n) →" only once n ≥ 1 | Chosen by the user | Keeps the home page's one action for a first visit (same reason the results link left it) |
| 3 | Save feedback | Optimistic: the button shows the last click at once; writes queue in click order; a failure falls back to the server's last answer and says so | Adopted | Out-of-order answers to quick clicks would leave the button and the server disagreeing. Mutation-checked: running writes at once turns the order test red |
| 4 | Where trending is fetched | In the browser (`useFetch` with `server: false`) | Adopted | The CDN caches `/api/trending` for a minute; a server render calls the route in-process and would skip that cache, querying Postgres on every visit |
| 5 | Phone layout | The trending save count gets its own line; on short screens the home link reads "Saved (n) →" | Adopted | Checked in the browser at 375×812 and 740×360: the count was cut off, and the long label would wrap under Recommend |
| 5b | A blue ring around the heart after a click | The heart's icon ignores pointer events; the click focuses the button, whose ring is for keyboards only. E2E: `toBeFocused` on the button | Fixed | Chrome let the `motion.svg` take focus and drew its own default ring on it |
| 5c | Keyboard focus rings missing site-wide | Dropped `focus:outline-none` wherever a `focus-visible:outline-*` ring follows (6 places); headings focused by code keep it. E2E: `focus-ring.spec.ts`, and the heart's ring in `collection.spec.ts` | Fixed | In Tailwind 4 `focus:outline-none` sets the outline style to none and `focus-visible:outline-3` doesn't set it back, so the ink rings never drew. A mouse click on a button isn't `:focus-visible`, so no ring appears on click |
| 6 | The home page scrolls 17 px at 740×360 | Not fixed here | Follow-up | It already did before this change (measured with the new link hidden) |
| 7 | Trending's window | All time instead of the last 7 days; copy "Top saves", the API drops `since` | Chosen by the user | Little traffic means a 7-day list is often empty |
| 8 | Count on read, or keep a counter table | Count on read | Chosen by the user | Simplest, and behind the CDN the count runs about once a minute. Measured at 1M saves: ~425 ms without help. Revisit with a counter table (one row per song, updated in the save/remove transaction) if the measured query passes ~100 ms on real data |
| 9 | The index for all-time trending | `(itunes_id, added_at)` replaces `(added_at)` (migration 0020) | Adopted | At 1M saves: ~175–215 ms with it (index-only scan, counted in song order, no spill to disk), ~425 ms with no index for it, 1,160 ms with no index at all (the latest-copy lookups scan the table). `(added_at)` had nothing left to filter |

## 2026-12-14 · Review of Part 7 (`/review-panel`, the uncommitted change)

Reviewers: security-abuse, eval-integrity, a11y, performance, abstraction-skeptic. The judge reran every piece of evidence.

| # | Finding | Ruling | Status | What was done |
|---|---|---|---|---|
| S1 | Every page now loads the collection, and a read without a cookie still wrote a rate-limit row: a Postgres write (and a Neon wake-up) on every first visit, for a constant answer | Must fix | Fixed | `GET /api/collection` answers the empty list before the rate limit when there's no cookie; any cookie is still counted. API test "reading without a cookie leaves nothing in the database" (red without the fix); the 429 test now reads with a cookie |
| A1 | On /collection, Remove from the keyboard dropped focus to `<body>`, and the removal wasn't announced | Must fix | Fixed | Focus moves to the next song's Remove, else the previous one, else the heading; the live region says "Removed X. N saved." The reviewer's E2E test (red without the fix; it now waits for the save before leaving the page) and two component tests |
| K1 | `toggle()`'s result type had no reader; `saves()` was a one-line helper | Follow-up | Done | `toggle()` resolves to nothing; the template writes the count |
| — | `/api/trending` with a random query string may skip the CDN | Rejected (unproven) | Open | Not reproducible locally. The rate-limit comment now matches the all-time query |
| — | No loading status on /trending, saves not announced, the heart losing focus when the record changes under it, Remove's target size, 200% zoom | Rejected (unproven) | Open | No test showed them |
| — | Performance: extra requests on home, possible layout shift, all-time cost, /trending LCP | Rejected (unproven) | Open | Nothing measured; the all-time cost is decision #8 above, and S1 removed the database work behind one of the requests |

## 2026-12-14 · Part 8: Taste Check API integration tests

`tests/api/blind-tests.api.spec.ts`: 9 tests through the built server's HTTP, for what only the route decides. The rules themselves stay in the service tests.

| # | Decision | Why |
|---|---|---|
| 1 | Test status codes, cookie ownership, CSRF and "a refused request writes nothing"; don't repeat the service tests' round composition | Each layer tests what it decides; duplicates would fail together and say nothing new |
| 2 | Every rating that goes through is 4, 4, 4 | Stats are shared by all tests, and the browser test running alongside expects both averages at 4.0 |
| 3 | Mutation-checked: each guard removed, rebuilt, and its test seen red (table in concepts §34) | A new test that passes at once might be passing for the wrong reason |
| 4 | Kept the route's "no cookie → 404" check although removing it alone keeps the tests green | The service's `visitor_id` match refuses the same request; two layers on purpose. Removing both turns the test red |
| 5 | No bug found | Every guarantee the README states held over HTTP |

## 2026-12-14 · Part 9: the README

| # | Decision | Why |
|---|---|---|
| 1 | Three new sections, The API (endpoints, the layers, one request walked through), Data (constraints, concurrency, measured indexes, why only SQL) and Testing (five layers, counts, what each proves), placed after the Taste Check | The product comes first; the engineering follows for readers who look for it. Each claim points to code, a test or a measurement |
| 2 | Name Nitro's role ("h3 plays the role Express plays") instead of adding Express | One sentence answers "which Node framework?"; a second server would need its own answer to "why two?" |
| 3 | Every number from a run on 2026-12-14: 691 Vitest (257 unit, 181 database, 253 components), 39 Playwright (31 API, 8 browser), 21 migrations, the index timings in this log | "About 500 tests" had gone stale; exact counts can be checked |
| 4 | Checked by following the README in a fresh clone against an empty database: install, all 21 migrations, dev server, the home, saved-songs and top-saves pages, `/openapi.json` | It found the OpenAPI version was 3.2, not 3.1. `pnpm db:up` was skipped there: the running container already holds port 5434 |
| 5 | `/api/trending`'s OpenAPI summary still said "this week" (left over from Part 7) | Fixed to "of all time" and regenerated |

## 2026-12-14 · A full collection is told on the heart

| # | Decision | Why |
|---|---|---|
| 1 | With 20 songs saved, an unsaved heart is disabled and "Your collection is full · See it" opens in a tip under it; the line under the record no longer says it (my call). Same on /trending | The reason sits where the visitor tried to act, and the line under the record stays for Explore |
| 2 | `aria-disabled`, not `disabled` | A disabled button takes no hover, focus or tap, so a phone could never show why. A screen reader hears "Your collection is full" as the heart's description |
| 3 | Opens on mouse hover, on a tap (phones have no hover), or with Enter; closes on a second tap, a tap elsewhere, Escape, or the mouse leaving | Same as the AI reason's tooltip. A tap's `pointerenter` is ignored, or the tap would open the tip and its click close it (the phone test fails without that check) |
| 4 | A mouse click on a heart whose tip the hover opened keeps it open | Found in the browser: a mouse hovers before it clicks, so a click asking why closed the tip at once |
| 5 | The gap between heart and tip is padding inside the tip | The mouse crosses it on the way to "See it"; as margin it left the hover area and closed the tip |
| 6 | Phone checked with Playwright's `tap()` (real touch events) at 375 px; the disabled heart is tapped with `force`, since Playwright waits for an `aria-disabled` element to become enabled | The browser pane sends mouse clicks even in its phone size |

## 2026-12-14 · Smoke test after deploy: the artist search hung

| # | Finding / decision | Why |
|---|---|---|
| 1 | Both smoke runs (desktop and phone) typed "Tame Impala", pressed Enter and waited 15 s for it to be added. The traces show `/api/artists/search` still pending, with the cached "Tame Impala" already listed; a minute later the live search answered in 3.9 s (cold), then 0.4 s | Enter during a search waits for MusicBrainz's ranking, and nothing bounded that wait. A new deploy starts with an empty in-memory search cache, so the smoke test always asks MusicBrainz live |
| 2 | Every MusicBrainz and ListenBrainz request now gives up after 5 s (`AbortSignal.timeout` in the budgeted fetch both clients use), and isn't resent | Without it a hung connection waits until Vercel stops the function. A failed search already lets Enter take the top match on screen; a new component test covers that case |
| 3 | iTunes requests have no such limit yet | Follow-up: a hung iTunes lookup would keep a Play button spinning, not block a page. Same fix, in `withItunesBudget` |
| 4 | Server logs for the hung request weren't available (no Vercel CLI here), so whether MusicBrainz or ListenBrainz hung is unknown | The limit covers both |

