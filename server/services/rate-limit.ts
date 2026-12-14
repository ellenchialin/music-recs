import { and, like, lt, notLike, or, sql } from "drizzle-orm";
import type { H3Event } from "h3";
import { getDb, type Db } from "../db/client";
import { rateLimits } from "../db/schema";
import { parseRateLimitEnv } from "../utils/env";
import {
  checkLimit,
  clientBucket,
  hashClientIp,
  pickClientIp,
  windowStart,
  type RateLimitResult,
  type RateLimitRule,
} from "../utils/rate-limit";

// Each write has a 1% chance to delete windows older than an hour, so no cron job is needed.
// Keys starting "daily:" count per day, so they're kept two days
const CLEANUP_PROBABILITY = 0.01;
const KEEP_MS = 60 * 60 * 1000;
const KEEP_DAILY_MS = 48 * 60 * 60 * 1000;

type Deps = {
  db: Db;
  now: Date;
  random?: () => number;
};

// Records a request and says whether it's allowed. key: e.g. "search:<ip hash>". cost: how many
// hits the request counts as, for requests that bundle several lookups
export async function hitRateLimit(
  { db, now, random = Math.random }: Deps,
  key: string,
  rule: RateLimitRule,
  cost = 1,
): Promise<RateLimitResult> {
  // The increment runs in SQL, so concurrent requests can't both read 5 and write 6
  const [row] = await db
    .insert(rateLimits)
    .values({ key, windowStart: windowStart(now, rule.windowMs), count: cost })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + ${cost}` },
    })
    .returning({ count: rateLimits.count });

  if (random() < CLEANUP_PROBABILITY) {
    const before = (ms: number) => lt(rateLimits.windowStart, new Date(now.getTime() - ms));
    await db
      .delete(rateLimits)
      .where(
        or(
          and(notLike(rateLimits.key, "daily:%"), before(KEEP_MS)),
          and(like(rateLimits.key, "daily:%"), before(KEEP_DAILY_MS)),
        ),
      );
  }

  return checkLimit(row!.count, rule, now);
}

// Per IP, per minute unless the window says otherwise, for routes that call external APIs or write.
// Tune after play-testing
export const RATE_LIMITS = {
  // Low because an uncached request can make dozens of external calls (see external-budget.ts)
  recommendations: { limit: 10, windowMs: 60_000 },
  // Debounced, but fast typing still sends a dozen or so a minute
  search: { limit: 60, windowMs: 60_000 },
  // Asked alongside every search; only our own database, so cheaper
  knownSearch: { limit: 120, windowMs: 60_000 },
  // Starting a round fetches recommendations and control songs; rating is cheap but shares the limit
  blindTest: { limit: 12, windowMs: 60_000 },
  stats: { limit: 30, windowMs: 60_000 },
  // Counted per artist, not per request: one request carries a whole page (up to 10), and each
  // artist whose song isn't cached yet costs a MusicBrainz link lookup, so per request one visitor
  // could use up the budget. 60 is about six pages a minute, plus the visitor's own retries
  previews: { limit: 60, windowMs: 60_000 },
  // One per page of records, like recommendations; the LLM itself is capped site-wide per day
  reasons: { limit: 20, windowMs: 60_000 },
  // Each run makes several model calls; a person rewording their description a few times fits
  describe: { limit: 6, windowMs: 60_000 },
  // Only our own database, but it writes: enough to save a whole page and rearrange it, not enough
  // for a script to churn rows (and the trending counts built on them). A read without a cookie isn't
  // counted: its answer is a constant that needs no database
  collection: { limit: 60, windowMs: 60_000 },
  // One grouped query over every save (~175–215 ms at a million), usually answered by the CDN; a page
  // asks once
  trending: { limit: 30, windowMs: 60_000 },
  // Saves that make a new visitor (no cookie yet), per hour: trending counts visitors, so this
  // bounds how many one address can mint (review S1). A person needs one; a shared address a few
  newVisitor: { limit: 20, windowMs: 3_600_000 },
} satisfies Record<string, RateLimitRule>;

// The visitor's hashed address bucket (an IPv4 address or an IPv6 /64), never the address itself
export function visitorKey(event: H3Event): string {
  const { RATE_LIMIT_SALT, trustProxy } = parseRateLimitEnv();
  const ip = pickClientIp({
    forwardedFor: getRequestHeader(event, "x-forwarded-for"),
    socketAddress: event.node.req.socket?.remoteAddress,
    trustProxy,
  });
  return hashClientIp(clientBucket(ip), RATE_LIMIT_SALT);
}

// Throws 429 with Retry-After when over the limit. Outside Vercel, SSR's internal requests have no
// socket address and share the "unknown" bucket; that only matters in local dev
export async function enforceRateLimit(event: H3Event, name: keyof typeof RATE_LIMITS, cost = 1) {
  const key = `${name}:${visitorKey(event)}`;
  const result = await hitRateLimit({ db: getDb(), now: new Date() }, key, RATE_LIMITS[name], cost);
  if (!result.allowed) {
    setResponseHeader(event, "Retry-After", result.retryAfter);
    throw createError({ statusCode: 429, statusMessage: "Too many requests, try again in a minute" });
  }
}
