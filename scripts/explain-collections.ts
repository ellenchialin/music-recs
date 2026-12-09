// Seeds a throwaway music_bench database with collections at a realistic scale, then shows each
// query's plan and time with and without the index meant to serve it. "Without" drops the index
// inside a transaction that is rolled back, so the schema never really changes.
// Run with `pnpm db:explain-collections` (needs `pnpm db:up`)
import postgres from "postgres";
import { z } from "zod";
import { prepareDatabase } from "../tests/setup/db-global-setup";

const env = z
  .object({ BENCH_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).default("postgres://app:app@localhost:5434/music_bench") })
  .parse(process.env);

// Thrown to roll a transaction back on purpose
class Rollback extends Error {}

const VISITORS = 20_000;
const COLLECTIONS_PER_VISITOR = 5;
const ITEMS_PER_COLLECTION = 10;

await prepareDatabase(env.BENCH_DATABASE_URL);
const sql = postgres(env.BENCH_DATABASE_URL, { max: 1, onnotice: () => {} });

try {
  await seed();
  const [{ visitor_id: visitorId, id: collectionId }] = await sql`select visitor_id, id from collections limit 1 offset 54321`;

  await compare("A visitor's collections, newest first", ["collections_visitor_name"], (tx) =>
    tx`explain (analyze, buffers) select * from collections where visitor_id = ${visitorId} order by created_at desc`,
  );

  // The primary key also starts with collection_id and would stand in for the position index, so
  // "without" drops both
  await compare("One collection's songs in order", ["collection_items_position", "collection_items_collection_id_itunes_id_pk"], (tx) =>
    tx`explain (analyze, buffers) select * from collection_items where collection_id = ${collectionId} order by position`,
  );

  await compare("Deleting a visitor (the FK's cascade has to find their collections)", ["collections_visitor_name"], (tx) =>
    tx`explain (analyze, buffers) delete from visitors where id = ${visitorId}`,
  );
} finally {
  await sql.end();
}

async function seed() {
  const [{ count }] = await sql`select count(*)::int as count from collections`;
  if (count === VISITORS * COLLECTIONS_PER_VISITOR) return;

  console.log(`Seeding ${VISITORS} visitors, ${VISITORS * COLLECTIONS_PER_VISITOR} collections, ${VISITORS * COLLECTIONS_PER_VISITOR * ITEMS_PER_COLLECTION} songs…`);
  await sql`truncate visitors cascade`;
  // Generated in SQL: a million inserts from Node would take minutes
  await sql`insert into visitors (id) select gen_random_uuid() from generate_series(1, ${VISITORS})`;
  await sql`
    insert into collections (visitor_id, name, created_at)
    select v.id, 'List ' || n, now() - (random() * interval '90 days')
    from visitors v cross join generate_series(1, ${COLLECTIONS_PER_VISITOR}) n`;
  await sql`
    insert into collection_items (collection_id, itunes_id, artist_mbid, artist, title, position, added_at)
    select c.id, (random() * 1e9)::bigint * 10 + n, gen_random_uuid(), 'Artist ' || n, 'Song ' || n, n - 1,
           now() - (random() * interval '30 days')
    from collections c cross join generate_series(1, ${ITEMS_PER_COLLECTION}) n`;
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
