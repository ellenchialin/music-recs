// Seeds a throwaway music_bench database with collections at a realistic scale, then shows each
// query's plan and time with and without the index meant to serve it. "Without" drops the index
// inside a transaction that is rolled back, so the schema never really changes.
// Run with `pnpm db:explain-collections` (needs `pnpm db:up`)
import { PgDialect } from "drizzle-orm/pg-core";
import postgres from "postgres";
import { z } from "zod";
import { trendingQuery } from "../server/services/trending";
import { prepareDatabase } from "../tests/setup/db-global-setup";

const env = z
  .object({ BENCH_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).default("postgres://app:app@localhost:5434/music_bench") })
  .parse(process.env);

// Thrown to roll a transaction back on purpose
class Rollback extends Error {}

// One collection per visitor (the collections_visitor constraint), at most 20 songs each
const VISITORS = 100_000;
const ITEMS_PER_COLLECTION = 10;
// Bumped when the seed changes, so an older music_bench is seeded again
const SEED_VERSION = "5: popular songs, saves over 90 days, stored in time order";

await prepareDatabase(env.BENCH_DATABASE_URL);
const sql = postgres(env.BENCH_DATABASE_URL, { max: 1, onnotice: () => {} });

try {
  await seed();
  const [{ visitor_id: visitorId, id: collectionId }] = await sql`select visitor_id, id from collections limit 1 offset 54321`;

  await compare("A visitor's collection", ["collections_visitor"], (tx) =>
    tx`explain (analyze, buffers) select * from collections where visitor_id = ${visitorId}`,
  );

  // The primary key and the one-song-per-artist constraint also start with collection_id and would
  // stand in for the position index, so "without" drops all three
  await compare("One collection's songs in order", ["collection_items_position", "collection_items_collection_id_itunes_id_pk", "collection_items_artist"], (tx) =>
    tx`explain (analyze, buffers) select * from collection_items where collection_id = ${collectionId} order by position`,
  );

  await compare("Deleting a visitor (the FK's cascade has to find their collection)", ["collections_visitor"], (tx) =>
    tx`explain (analyze, buffers) delete from visitors where id = ${visitorId}`,
  );

  // The route's own query, not a copy: an earlier copy measured one aggregate where the route had five
  const trending = new PgDialect().sqlToQuery(trendingQuery(new Date(Date.now() - 7 * 24 * 3600 * 1000)));
  await compare("Trending: the songs saved most in the last 7 days", ["collection_items_added_at"], (tx) =>
    tx.unsafe(`explain (analyze, buffers) ${trending.sql}`, trending.params as postgres.ParameterOrJSON<never>[]),
  );
} finally {
  await sql.end();
}

async function seed() {
  const [{ seeded }] = await sql`select obj_description('collection_items'::regclass) as seeded`;
  if (seeded === SEED_VERSION) return;

  console.log(`Seeding ${VISITORS} visitors and collections, ${VISITORS * ITEMS_PER_COLLECTION} songs…`);
  await sql`truncate visitors cascade`;
  // Generated in SQL: a million inserts from Node would take minutes
  await sql`insert into visitors (id) select gen_random_uuid() from generate_series(1, ${VISITORS})`;
  await sql`
    insert into collections (visitor_id, name, created_at)
    select id, 'Saved', now() - (random() * interval '90 days') from visitors`;
  await sql`
    insert into collection_items (collection_id, itunes_id, artist_mbid, artist, title, position, added_at)
    select collection_id, song, gen_random_uuid(), 'Artist ' || song, 'Song ' || song, n - 1, at
    from (
      -- random() in the select list runs once per row. (In a lateral subquery that doesn't refer to
      -- the collection, Postgres caches it per n, and every collection got the same ten songs)
      -- A few songs are saved by thousands, most by a handful: random() cubed piles up near 0.
      -- "* 100 + n" keeps each collection's songs distinct (the primary key)
      select c.id as collection_id, n, (power(random(), 3) * 50000)::bigint * 100 + n as song,
             now() - random() * interval '90 days' as at
      from collections c cross join generate_series(1, ${ITEMS_PER_COLLECTION}) n
    ) s
    -- In time order, as saves arrive in production: this week's rows end up together on disk
    order by at`;
  await sql.unsafe(`comment on table collection_items is '${SEED_VERSION}'`);
  // Fresh statistics, so the planner knows the table sizes like it would in production
  await sql`analyze`;
}

// Runs the EXPLAIN twice, each in a transaction that is rolled back: once as is, once without the
// named indexes or constraints (a unique constraint is backed by an index of the same name)
async function compare(title: string, drop: string[], explain: (tx: postgres.TransactionSql) => Promise<{ "QUERY PLAN": string }[]>) {
  console.log(`\n=== ${title} ===`);
  for (const withIndex of [true, false]) {
    await sql
      .begin(async (tx) => {
        if (!withIndex) {
          for (const name of drop) {
            const [constraint] = await tx`select conrelid::regclass::text as table from pg_constraint where conname = ${name}`;
            await tx.unsafe(constraint ? `alter table ${constraint.table} drop constraint ${name} cascade` : `drop index ${name}`);
          }
        }
        const plan = await explain(tx);
        console.log(`--- ${withIndex ? "with" : "without"} ${drop.join(" and ")}`);
        console.log(plan.map((row) => row["QUERY PLAN"]).join("\n"));
        throw new Rollback();
      })
      .catch((err) => {
        if (!(err instanceof Rollback)) throw err;
      });
  }
}
