import { and, eq, gt } from "drizzle-orm";
import type { Db } from "../db/client";
import { rateLimits } from "../db/schema";
import { ItunesError, type ItunesClient } from "../itunes/client";
import { ListenbrainzError } from "../listenbrainz/client";
import { MusicbrainzError } from "../musicbrainz/client";
import { hitRateLimit } from "./rate-limit";

// Site-wide caps on calls to external APIs. Per-IP limits alone don't help: one uncached
// recommendation can make ~46 calls, and many IPs together could still get our key or server
// banned. Over budget, wrappers throw the client's own error so existing handling applies
// (a card's preview becomes "error" and isn't cached; a MusicBrainz failure becomes a 502)

const MINUTE = 60_000;
// iTunes allows about 20 a minute. MusicBrainz and ListenBrainz allow one
// a second each (MusicBrainz per IP, and Vercel's IPs are shared, so bursts still meet 503s)
const ITUNES_PER_MINUTE = 20;
const MUSICBRAINZ_PER_MINUTE = 60;
// A quarter of it per visitor, so one visitor can't spend it all and lock everyone else out of
// search for the minute (phase 5 review S1, S2). Search answers from a day cache and previews fall
// back to iTunes' name search, so a normal visit rarely notices
const MUSICBRAINZ_PER_VISITOR_PER_MINUTE = 15;
const LISTENBRAINZ_PER_MINUTE = 60;
// MusicBrainz's 503 means "slow down"; a second later it usually answers
const MUSICBRAINZ_RETRY_MS = 1000;
// How long a MusicBrainz or ListenBrainz request may take. Both usually answer within a second;
// without a limit a hung connection waits until the platform stops the function, and a visitor's
// search waits with it (smoke test, 2026-12-14). Short enough that a search, its retry and the
// listener lookup after it still end before anyone gives up
const UPSTREAM_TIMEOUT_MS = 5000;
// How long to leave iTunes alone after it throttles us
const BREAKER_MS = 5 * MINUTE;

type Deps = { db: Db; now: () => Date; limit?: number };

async function takeFromBudget({ db, now }: Deps, name: string, limit: number): Promise<boolean> {
  const result = await hitRateLimit({ db, now: now() }, `budget:${name}`, { limit, windowMs: MINUTE });
  return result.allowed;
}

// The breaker is a rate_limits row stamped with the time it tripped; old rows are cleaned up there
async function breakerOpen({ db, now }: Deps, name: string): Promise<boolean> {
  const since = new Date(now().getTime() - BREAKER_MS);
  const [row] = await db
    .select({ key: rateLimits.key })
    .from(rateLimits)
    .where(and(eq(rateLimits.key, `breaker:${name}`), gt(rateLimits.windowStart, since)))
    .limit(1);
  return Boolean(row);
}

async function tripBreaker({ db, now }: Deps, name: string) {
  await db.insert(rateLimits).values({ key: `breaker:${name}`, windowStart: now(), count: 1 }).onConflictDoNothing();
}

// Every method (song search, artist search, song lookup) shares one budget and one breaker
export function withItunesBudget<T extends Partial<ItunesClient>>(client: T, deps: Deps): T {
  const limit = deps.limit ?? ITUNES_PER_MINUTE;
  const wrapped = Object.entries(client).map(([name, fn]) => [
    name,
    async (...args: unknown[]) => {
      if ((await breakerOpen(deps, "itunes")) || !(await takeFromBudget(deps, "itunes", limit))) {
        throw new ItunesError(`${name}: skipped, over the site-wide budget`, 429);
      }
      try {
        return await (fn as (...a: unknown[]) => Promise<unknown>)(...args);
      } catch (err) {
        if (err instanceof ItunesError && (err.status === 403 || err.status === 429)) await tripBreaker(deps, "itunes");
        throw err;
      }
    },
  ]);
  return Object.fromEntries(wrapped) as T;
}

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
type FetchDeps = Deps & { fetch?: Fetch; sleep?: (ms: number) => Promise<void>; timeoutMs?: number };

// The MusicBrainz and ListenBrainz clients send one request per batch, so their budgets wrap fetch
// itself: every request, batch or retry takes from the budget, and a retry resends only the request
// that failed. A dropped connection (Node's fetch rejects with a TypeError, e.g. ECONNRESET on a
// pooled connection the other side had closed) is resent once at once: a fresh connection usually
// works, and the visitor would otherwise get "Music data is unavailable" (seen live, 2026-12-02).
// Pass the result as the client's fetch
function budgetedFetch(
  deps: FetchDeps,
  budget: { name: string; limit: number; overBudget: () => Error; retryOn503Ms?: number },
): Fetch {
  const fetch = deps.fetch ?? globalThis.fetch;
  const limit = deps.limit ?? budget.limit;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const timeoutMs = deps.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  // A timeout rejects with a TimeoutError, not a TypeError, so it isn't resent: the upstream that
  // just hung would most likely hang again
  const send: Fetch = async (input, init) => {
    if (!(await takeFromBudget(deps, budget.name, limit))) throw budget.overBudget();
    const timeout = AbortSignal.timeout(timeoutMs);
    return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  };
  const sendOrResend: Fetch = (input, init) =>
    send(input, init).catch((err: unknown) => {
      if (err instanceof TypeError) return send(input, init);
      throw err;
    });
  return async (input, init) => {
    const res = await sendOrResend(input, init);
    if (res.status !== 503 || budget.retryOn503Ms === undefined) return res;
    await sleep(budget.retryOn503Ms);
    return send(input, init);
  };
}

export function budgetedMusicbrainzFetch(deps: FetchDeps): Fetch {
  return budgetedFetch(deps, {
    name: "musicbrainz",
    limit: MUSICBRAINZ_PER_MINUTE,
    overBudget: () => new MusicbrainzError("skipped, over the site-wide budget", 429),
    retryOn503Ms: MUSICBRAINZ_RETRY_MS,
  });
}

// The site-wide budget, behind the visitor's own share of it. visitor: the hashed address bucket
// the per-route limits use
export function visitorMusicbrainzFetch(deps: FetchDeps, visitor: string): Fetch {
  const site = budgetedMusicbrainzFetch(deps);
  return async (input, init) => {
    if (!(await takeFromBudget(deps, `musicbrainz:${visitor}`, MUSICBRAINZ_PER_VISITOR_PER_MINUTE))) {
      throw new MusicbrainzError("skipped, over this visitor's allowance", 429);
    }
    return site(input, init);
  };
}

export function budgetedListenbrainzFetch(deps: FetchDeps): Fetch {
  return budgetedFetch(deps, {
    name: "listenbrainz",
    limit: LISTENBRAINZ_PER_MINUTE,
    overBudget: () => new ListenbrainzError("skipped, over the site-wide budget", 429),
  });
}
