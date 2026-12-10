# Music Recs

Enter artists you like, or describe a vibe for an AI agent to find some → get song recommendations (preview + reason) → explore deeper from any record → a blind test measures how good the recommendations are. The spec is in `SPEC.md`; decisions already made are in `docs/ai-log.md` (when they disagree, the decision wins).

## Stack

Nuxt 4 (Vue 3) + strict TypeScript, Pinia, Tailwind, VueUse, Postgres 17 (Docker locally) + Drizzle ORM, zod, Vitest + `@nuxt/test-utils`, Playwright, pnpm, Node 24 LTS. Deployed on Vercel + Neon. `api/` is a long-running NestJS worker (pnpm workspace package `@music-recs/api`): job queues for work serverless can't do (MusicBrainz at 1 request a second, cache warming, trending). It shares `server/db/schema.ts` and the migrations; visitors only ever talk to Nitro.

## Commands

Run `nvm use` first (Node 24; Nuxt doesn't support Homebrew's Node 25).

| Command | Purpose |
|---|---|
| `pnpm dev` | Dev server at http://localhost:3000 |
| `pnpm test` / `pnpm test:watch` | All Vitest projects: `unit` (pure functions in `server/`, `shared/` and `tests/`), `db` (`*.db.test.ts` against `music_test`; run `pnpm db:up` first), `nuxt` (components in `app/`, happy-dom) |
| `pnpm test:unit` / `pnpm test:db` | One project only |
| `pnpm test:e2e` | Playwright (`tests/e2e/`): builds, then tests against the built server on port 3100 and the `music_e2e` database, seeded from fixtures. Run `pnpm db:up` first; install the browser once with `pnpm exec playwright install chromium` |
| `pnpm test:api` | Integration tests for API routes (`tests/api/*.api.spec.ts`): Playwright's `api` project (plus `api-limits`, `*.limits.api.spec.ts`, which runs after it alone because it counts every request from this machine's address), plain HTTP against the same build, port and `music_e2e` seed as `pnpm test:e2e` (which runs it too) |
| `pnpm test:smoke` | Playwright against the live site (`tests/smoke/`, `playwright.smoke.config.ts`): each phase against the budgets in `tests/smoke/budgets.ts` (Core Web Vitals, Nielsen), desktop and a throttled phone. Real APIs; runs after each production deploy and weekly via `.github/workflows/smoke.yml` (the weekly run only reports budgets: `SMOKE_REPORT_ONLY=1`) |
| `pnpm openapi` | Regenerate `public/openapi.json` (the Nitro API's OpenAPI document, served at `/openapi.json`) after changing a route's contract in `server/contracts/`; CI fails while it is stale |
| `pnpm typecheck` | `nuxt typecheck` (vue-tsc), plus `tsc` for the Playwright files |
| `pnpm lint` | ESLint (`@nuxt/eslint`) |
| `pnpm --filter @music-recs/api dev` | The NestJS worker at http://localhost:3001 (Swagger UI at `/docs`); reads `../.env` |
| `pnpm --filter @music-recs/api test` | Its Vitest projects: `api-unit` (`api/src/**/*.test.ts`) and `api-int` (`api/test/*.int.test.ts`, the real Nest app with supertest against `music_test`, and its queues against Redis; run `pnpm db:up` first) |
| `pnpm --filter @music-recs/api openapi` | Regenerate `api/openapi.json` after changing a route; CI fails while it is stale |
| `pnpm --filter @music-recs/api typecheck` | `tsc` for `api/` (root `pnpm typecheck` doesn't cover it) |
| `pnpm db:up` / `pnpm db:down` | Local Postgres 17 (Docker, port 5434; dev DB `music`, test DB `music_test`) and Redis 7 for the worker's queues (port 6380; tests use database 1) |
| `pnpm db:generate` / `pnpm db:migrate` | Generate / apply migrations with drizzle-kit (schema in `server/db/schema.ts`) |
| `pnpm db:explain-collections` | Seed `music_bench` (1M saved songs) and print each collections query's `EXPLAIN ANALYZE` with and without its index |
| `pnpm db:studio` | Drizzle Studio for browsing tables |
| `pnpm db:sandbox` | psql into `music_test` |
| `pnpm record:itunes` | Re-record `server/itunes/fixtures/` from the real iTunes Search API (no key needed) |
| `pnpm record:musicbrainz` / `pnpm record:listenbrainz` | Re-record `server/musicbrainz/fixtures/` / `server/listenbrainz/fixtures/` (no key; MusicBrainz allows 1 request a second and often answers 503, so the script waits and retries) |
| `pnpm record:genres` | Re-record MusicBrainz's genre list into `server/musicbrainz/genres.json` (one request, no key). The Taste Check's control genre must be on it |
| `pnpm record:reasons` | Ask Claude for real reasons for a few seed sets, print them for a quality check and save the first answer's raw event stream to `server/llm/fixtures/`. The only deliberate Claude call: run by hand when the prompt changes (needs `ANTHROPIC_API_KEY` and `pnpm db:up`) |
| `graphify update .` | Rebuild the code knowledge graph in `graphify-out/` (local, no LLM). Install once: `python3 -m venv ~/.local/share/graphify-venv && ~/.local/share/graphify-venv/bin/pip install graphifyy`, then link `bin/graphify` into `~/.local/bin` |

CI (`.github/workflows/ci.yml`) runs typecheck → lint → test, with E2E and the `api/` checks in parallel jobs.

## Conventions

- **TDD**: write a failing test → write the least code to pass → refactor. Every feature has a test before its implementation.
- The recommendation algorithm, sorting and rating statistics are pure functions in `server/utils/`, with tests next to the file (`*.test.ts`).
- External API (MusicBrainz, ListenBrainz, iTunes) and LLM responses are always validated with zod. Tests use recorded fixtures, never the real APIs.
- Environment variables are read through zod schemas, never directly from `process.env`.
- **UI theme**: retro-modern futuristic cyberpunk, with colors from my reference illustration (flat pink background, teal sun, thick navy ink lines, slate, plum, coral). Use only the tokens in `@theme` in `app/assets/css/main.css` (`bg-pink`, `text-ink`, `bg-teal`…) and `font-wide` (wide Archivo headings), never raw colors; add a token if one is missing. Flat fills and thick ink lines (`border-3 border-ink`); **no gradients, glows, shadows or monospace fonts**. Panels have square corners; circles are only for the sun and small icon controls (play buttons, the info badge). Effects wait for the day 7 polish.
- **No `!important`** (including Tailwind's `!` modifier). When rules conflict, make them mutually exclusive with variants (`short` / `tall` / `wide` in `main.css`, or `max-*` ranges) instead of relying on order.
- **UI motion**: interaction feedback (cards entering, test reveals, button presses) uses Motion for Vue (`motion-v`), not hand-written CSS transitions. Use `layout` animations for reordering and `AnimatePresence` for enter/exit; take timing and spring values from `app/utils/motion.ts`. Keep `MotionConfig reduced-motion="user"` in `app.vue`: it respects the system's reduced-motion setting.
- **Everything is in English**: UI copy (page text, `aria-label`, `alt`, error messages), code comments and docs.
- **Comments only where needed**: explain why (background, pitfalls, trade-offs), not what the code already says. Keep them short. Test names describe behavior, so tests rarely need comments.
- No personal data; nothing that identifies a user beyond the anonymous ID.
- Don't touch migrations unless the schema changes; migrations are always generated by drizzle-kit.
- Commit only when I say so.

## How we work

My background: frontend engineer (4 years of React and TypeScript, some Vue). On my previous project (job-alert-triage) I learned Postgres, Drizzle, API routes, transactions, idempotent writes, advisory locks and evals.

This project keeps that project's learning loop, plus TDD. Since 2026-12-02 there are no exercises: Claude writes all the code and keeps explaining it (`docs/exercises/` stays as a record).

1. **Concept first**: explain new concepts with frontend analogies and add them to `docs/concepts.md`.
2. **Demo** (Claude): write the tests first and explain in plain words what each one checks; then write the implementation and walk through it.
3. **See the result**: not just green tests, but the result itself: the page, the API's JSON, the tables in Drizzle Studio.
4. **Review** (Claude): raise "what if…" cases and cover the ones that matter with tests.

Copyable code blocks in docs must run as-is, with no `?` placeholders.

After each step, explain: the concept used, why it's designed this way, alternatives and trade-offs, and how I can verify it myself.

Review: the session that wrote the code never reviews it. Reviewer subagents in `.claude/agents/` each take one stance in a clean context (only the diff, `SPEC.md`, this file and `docs/ai-log.md`) and back every finding with evidence: a failing test, a reproducible request or a measurement. Pick the ones the change touches: `eval-integrity` (blind test, stats), `security-abuse` (APIs, cookies, LLM cost), `performance`, `a11y` (pages, components), `abstraction-skeptic` (new layers). Then hand all findings to `judge`, which reruns the evidence and sorts them into must fix / follow-up / rejected. `/review-panel [range] [reviewer…]` runs all of this; only I start it (it's several agents and a build), but suggest it in one line when a finished feature, a change before a PR or deploy, or a change to `server/api`, rate limits, the LLM or the blind test hasn't been reviewed. Not for docs-only changes.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
