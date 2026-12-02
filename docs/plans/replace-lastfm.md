# Replacing Last.fm

Status: adopted, 2026-12-02 (decisions at the end).

## Why

Since 2026-12-01 Last.fm answers every read method from our key with HTTP 403, error 33 "Pro Required". Its API Terms of Service now say "If you wish to access and use the API and Last.fm Data, other than for scrobbling, then you are required to have an active Pro account". The late-November reversal exempts scrobbling only. Paying wouldn't be enough either: the terms also require written approval before pages using the API go public (2.5) and cap use at 50,000 requests a month (4.4). The project rule is no paid services.

On the live site, cached artists still work; every uncached artist gets 502 "Music data is unavailable", and the cache expires within 30 days. The 2026-12-02 deploy smoke run failed on this.

## What the app takes from Last.fm

| Use | Last.fm method | Where |
|---|---|---|
| Similar artists, with a match score (the core of the algorithm) | `artist.getSimilar` | `server/cache/lastfm.ts`, `server/utils/recommend/*` |
| Artist type-ahead and resolving a seed name | `artist.search` (+ autocorrect) | `server/services/artist-search.ts`, `recommendations.ts` |
| Listener counts (Obscure / Mainstream, known-artist ranking) | `artist.getInfo` | `server/cache/lastfm.ts`, `utils/recommend/popularity.ts`, `known-artists.ts` |
| Genre tags (reasons prompt, the blind test's control tag) | `artist.getInfo` / `getTopTags` | `reasons.ts`, `blind-tests.ts` |
| Top artists for a tag (blind test control songs, By vibe tool) | `tag.getTopArtists` | `server/cache/tag-charts.ts`, `taste-tools.ts` |
| Which track to preview | `artist.getTopTracks` | `server/cache/tracks.ts` (then iTunes) |

## Candidates

| Source | Similar artists | Search | Popularity | Tags | Top tracks | Verdict |
|---|---|---|---|---|---|---|
| **ListenBrainz** (MetaBrainz) | Yes, `labs.api.listenbrainz.org/similar-artists` by MBID, several MBIDs per call | No | Yes, `POST /1/popularity/artist`, many MBIDs per call, no token | No | Needs a token since 2026 | **Use**: similar artists, popularity |
| **MusicBrainz** (MetaBrainz) | No | Yes, with a disambiguation line per artist | No | Yes, community tags; several artists per call (`arid:A OR arid:B`) | No | **Use**: search, identity (MBID), tags, artists by tag |
| **iTunes Search** | No | Yes | No | Coarse genre | Yes, songs per artist with previews | **Keep** for previews and covers; also pick the track (filter features and remixes) |
| Deezer | Yes, good results | Yes | Fan counts | 22 coarse genres | Empty from Taiwan | **Rejected**: terms (updated 2026-10-27) require approval, forbid local copies of any content, and forbid using content "in connection with any artificial intelligence systems or large language models", which rules out reasons and By vibe. Also unavailable in Taiwan (already noted in the README) |
| Last.fm with Pro | — | — | — | — | — | **Rejected**: paid, plus approval for public pages and 50k requests a month |
| Spotify | Related artists and recommendations closed to new apps (Nov 2024) | — | — | — | — | Rejected, as before |
| TheAudioDB | No | Yes | No | Genre, mood | Some | Rejected: bios and artwork only, nothing for similarity |
| YouTube Data, Radio Browser | No | — | — | — | — | Not music metadata for this |

### Evidence

Compared against 52 cached Last.fm similar lists from the dev database (`scratchpad/compare/compare.py`):

| | ListenBrainz | Deezer |
|---|---|---|
| Artists with results | 46 / 52 (with Last.fm's MBIDs; re-resolving through MusicBrainz recovered IVE, Joe Armon-Jones, 宇多田ヒカル) | 46 / 52 |
| Of its top 10, also in Last.fm's top 50 | 4.6 | 6.3 |
| Median latency | 1.0 s | 0.9 s |

Agreement with Last.fm measures "like the old algorithm", not quality; the blind test measures quality. Spot checks for ListenBrainz look right (IVE → TWICE, aespa; Joe Armon-Jones → Moses Boyd, Ezra Collective; Nubya Garcia → Moses Boyd, Theon Cross). Misses: sombr, ABCDEFG (no ListenBrainz data yet).

Batching works: three seeds' similar lists in one ListenBrainz call (1.3 s, ~100 each); three artists' tags in one MusicBrainz search.

## Limits and risks

- **MusicBrainz: 1 request a second per IP**, and a meaningful `User-Agent` with contact URL. From this machine it answered 503 even at one call every 2 s. Vercel's IPs are shared, so production may see more 503s. Mitigation: a site-wide budget of 1/s in `rate_limits`, cache everything (30 days, as now), prefer the local `artists` table for search, and back off on 503.
- **ListenBrainz: one call a second per application**, `User-Agent` required, `X-RateLimit-*` headers. The labs similar-artists endpoint has no stated stability promise.
- **Type-ahead can't call MusicBrainz per keystroke**: at one request a second for the whole site, a few visitors typing at once would exceed it. Type-ahead searches the local `artists` table; MusicBrainz is asked only when that finds too little, through the site-wide budget, and its results are stored. Its ranking is by text match, not popularity, so candidates are re-ranked with one ListenBrainz popularity call.
- **Search form matters**: plain text works best ("jungle" → Jungle, "sunset rollercoaster" → 落日飛車 through its alias); a fielded `artist:(…)` query ranks Jungle Brothers first. Plain text also matches stray words ("no such artist" → "[no artist]", "No Doubt"), so the client drops special-purpose entries and scores under 80.
- **Identity**: names are ambiguous ("Jungle" → Jungle Brothers first with a fielded query; "Steve Lacy" → the jazz saxophonist first). Popularity doesn't settle it (Jungle Brothers has more listeners than Jungle). MBIDs must become the identity, chosen by the visitor from type-ahead suggestions that show MusicBrainz's disambiguation line.
- **Coverage**: very new or very local artists may have no ListenBrainz similarity yet. They need a clear "not enough data for this artist yet" state, not a 502.
- **Licensing**: MetaBrainz's social contract puts factual data in the public domain; the exact license of ListenBrainz-derived data (similarity, popularity) isn't confirmed (the license page sits behind a bot check). Credit MusicBrainz and ListenBrainz on the site either way.

## Calls per uncached recommendation

Today: about 46 Last.fm calls. Proposed: seeds already carry MBIDs from type-ahead (0 calls), similar lists for all seeds (1 ListenBrainz call), popularity for the candidates (1 ListenBrainz call), tags for the recommended artists (1 MusicBrainz call), then iTunes per preview as now. About 3 MetaBrainz calls.

## Design

- **Clients**: `server/musicbrainz/` and `server/listenbrainz/`, each with zod schemas, recorded fixtures (`pnpm record:musicbrainz`, `pnpm record:listenbrainz`) and tests, like `server/lastfm/`. Each logs the upstream status and body before mapping a failure to 502.
- **Budgets**: `budgetedMusicbrainzFetch` (60 requests/min) and `budgetedListenbrainzFetch` (60/min) in `external-budget.ts`, replacing Last.fm's 200/min.
- **Schema** (decision 6: new tables beside the Last.fm ones, which v2 keeps using until phase 7 drops them):
  - `mb_artists`: `mbid` is the primary key; `name_norm` indexed but not unique (two Steve Lacys); `disambiguation`, `tags`, ListenBrainz `listeners`, and a fetched-at per source (MusicBrainz info, listeners, similar list). Similar artists are stored as rows too, name only, so type-ahead can find them.
  - `mb_artist_similar`: both sides reference `mb_artists`; `match` holds ListenBrainz's score scaled to 0–1 per list.
  - Songs keyed by artist MBID: `mb_artist_songs` (phase 4), one row per artist, null song fields meaning "checked, nothing found".
  - Tag charts from MusicBrainz tag search ranked by ListenBrainz popularity: phase 6, with the blind test control.
- **Algorithm v3** (`ALGO_VERSION = "v3"`): same merge and popularity re-rank over the new scores. The blind test's control group changes source too, so v3 numbers start fresh; `/stats` already separates versions.
- **Seeds**: type-ahead shows name plus disambiguation; the chosen MBID travels with the seed. URLs carry name plus MBID (decision 2).
- **By vibe tools**: same four tools on the new clients (search, tags and popularity, similar, top artists for a tag). The grounding rule stays: only artists a lookup returned.
- **Track choice**: iTunes songs for the artist's iTunes ID, skipping titles with "feat." for other artists, "Remix", "Live" where a studio version exists; most-listened isn't available without a ListenBrainz token. No ListenBrainz token for now (decision 4).
- **Attribution**: footer credit to MusicBrainz and ListenBrainz; remove Last.fm wording from the site, README, SPEC and og copy.

## Phases

Each phase is TDD and ends green.

1. **Clients and fixtures** ✅ 2026-12-02: `server/musicbrainz/` (plain-text search with Lucene escaping, `getArtists` by MBIDs with tags in one call, `searchByTag`) and `server/listenbrainz/` (`getSimilar` for several seeds in one call, `getPopularity` in one POST), `shared/user-agent.ts`, `pnpm record:musicbrainz` / `record:listenbrainz`. Error logging moves to phase 2 with the budgets.
2. **Budgets and error logging** ✅ 2026-12-02: `budgetedMusicbrainzFetch` and `budgetedListenbrainzFetch` (60 requests a minute each, site-wide) in `external-budget.ts`, passed to the clients as their `fetch`, so every batch and retry is charged; a MusicBrainz 503 is retried once after a second, resending only that request; `logIfUpstreamFailure` logs the upstream's error before the routes answer 502 (already used for Last.fm); the MusicBrainz client keeps MusicBrainz's own error text.
3. **Schema migration** and cache modules on MBIDs ✅ 2026-12-02: `mb_artists` and `mb_artist_similar` (migration 0008); `server/cache/artists.ts` with `getArtistsByMbid` (one MusicBrainz call for every stale artist), `getSimilarArtists` (one ListenBrainz call for every stale seed) and `getListeners` (one ListenBrainz call, one SQL update). `scaleScores` scales each similar list. Type-ahead (`known-artists.ts`) moves to `mb_artists` in phase 5.
4. **Recommendations v3** ✅ 2026-12-02: `getRecommendationsV3` (`server/services/recommendations-v3.ts`) takes seed and exclude MBIDs and runs the v2 ranking (labelled `v3`) on ListenBrainz lists, with the popularity re-rank on ListenBrainz listeners. The algorithm now matches artists by a `key` (the MBID in v3, the normalized name in v2), so two artists called Steve Lacy stay apart. Each record's song: `mb_artist_songs` (migration 0009) via `server/cache/artist-songs.ts`: the iTunes artist from MusicBrainz's Apple Music link, else an iTunes artist search chosen by name and MusicBrainz tags (`pickItunesArtist`), then that artist's own most popular song with a preview (`pickArtistSong`), trying the TW, US and JP stores. `getSimilarArtists` writes all stale seeds in 5 statements instead of 4 per seed. The routes still call v2 until phase 5.
5. **Seeds by MBID** ✅ 2026-12-02: the routes call v3. Type-ahead is one MusicBrainz search per text (cached a day), ordered by exact name, then ListenBrainz listeners, with the disambiguation line under each name; already-known artists come from `mb_artists`. Enter takes the highlighted or top suggestion (waiting for a running search), so every seed has an MBID. URLs pair names and MBIDs (`?seed=Jungle&mbid=…&explore=Pond&exploreMbid=…`); a name without one (an old link, a By vibe pick) makes the page ask which artist it meant. An empty ListenBrainz list shows "Not enough listening data yet". Phase 4 gates: S1, one iTunes `lookup?id=a,b,c` per store for the whole list; S2, each artist's iTunes ID is stored as soon as it is found (`song_fetched_at`, migration 0010), since MusicBrainz's search API returns no URL relations to batch the Apple Music links with; seeds capped at 3, excludes at 60, preview artists at 10; production MusicBrainz and ListenBrainz clients on their budgeted fetches. Taste Check, Stats and By vibe stay on v2 names until phase 6.
6. **Blind test control and By vibe tools** ✅ 2026-12-02: the control genre is the seeds' top tag that's on MusicBrainz's genre list (`genres.json`, `pnpm record:genres`); `getGenreChart` caches its most-listened artists 30 days (`mb_tag_charts`, migration 0011); rounds run on v3 with seeds stored as MBIDs, and a name-only Taste Check link sends the visitor to the recommendations page to pick the artist. The By vibe agent's tools use MusicBrainz and ListenBrainz and name artists by MBID; its picks arrive with MBIDs, so the recommendations page no longer asks which artist. `lastfm-artist-search.ts` removed.
7. **Final cleanup, once every use of Last.fm is replaced** ✅ 2026-12-02 (the user asked for this to be done last): Last.fm code, env key, v2 pipeline and its tables (migration 0012) removed; docs, diagram and fixtures moved to MusicBrainz and ListenBrainz. The site credit in the footer is a follow-up. The original list:
   - **Docs**: README (features, "How I built it", and the flow diagram), SPEC, CLAUDE.md (commands such as `pnpm record:lastfm`), `docs/diagrams/architecture.html`, `docs/concepts.md` where it describes Last.fm as current, site copy, og copy and attribution (MusicBrainz and ListenBrainz credit in the footer). `docs/ai-log.md` keeps its history.
   - **Remove Last.fm code**: `server/lastfm/` (client, schemas, fixtures), `server/cache/lastfm.ts`, `withLastfmBudget`, Last.fm in `server/services/clients.ts`, `upstream-error.ts` and `rate-limit.ts` comments, `scripts/record-lastfm-fixtures.ts` and its `package.json` script, `LASTFM_API_KEY` in `server/utils/env.ts`, `.env.example` and `.github/workflows/smoke.yml` (and the Vercel env var, by the user), Last.fm stubs in `tests/e2e/outside-world.ts`. Check with `grep -rni "lastfm\|last\.fm"` that only the decision log and this plan still mention it.
   - E2E fixtures re-recorded.
8. ✅ 2026-12-02: shipped in ellenchialin/music-recs#1 (merged as 5e3c756) after Neon 0008–0012; the smoke run passed on its rerun (the first one was a cold cache, see ai-log). The original step: **/review-panel** (security-abuse for the new clients and budgets, eval-integrity for the control group, performance for the call budget), then deploy and the smoke run. **Before the deploy, run migrations 0008 onward on Neon** (0008–0012 as of phase 7; 0012 drops the Last.fm tables) (`DATABASE_URL='<Neon direct connection string>' pnpm db:migrate`, by the user): they only add tables and a nullable column, so the live code keeps working, and the new code fails without them.

## Decisions (2026-12-02)

1. **Until v3 ships**: leave it as is. The site has no traffic yet, so uncached artists keep failing with the generic 502 and all effort goes to v3.
2. **Seed URLs**: name plus MBID (`?seed=Jungle&mbid=…`), so a shared link always means the same artist.
3. **Last.fm data already in production**: let it expire within 30 days rather than delete it. So the migration must keep old rows readable: rows without an MBID or MusicBrainz data count as stale and are refetched from the new sources, and the schema change can't assume every `artists` row has an MBID.
4. **Track choice**: iTunes' own ordering with the feature/remix/live filter; no ListenBrainz token for now.
5. **Blind test history**: v2 rounds stay as they are; v3 starts at zero (`/stats` separates versions).
6. **Schema** (phase 3): new tables keyed by MBID beside the Last.fm ones, not the existing tables changed in place. v2 keeps working and every phase stays green; new rows always have an MBID, so no "row without an MBID" handling; decision 3 still holds, since v3 never reads the old rows and phase 7 drops them long after they expire.
7. **Finding a record's song** (phase 4): the iTunes artist ID first, then that artist's songs, instead of v2's song search by "artist title" (searching "Jungle" returns other artists' songs called Jungle, and `attribute=artistTerm` doesn't help). The ID comes from MusicBrainz's Apple Music link (10 of 12 sampled artists have one; Moses Boyd doesn't), else from iTunes' artist search by name (ten artists called Jungle), choosing by genre against the MusicBrainz tags.
