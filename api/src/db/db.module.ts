import { Global, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
// The Nuxt app's schema: one source of truth for tables, and drizzle-kit stays the only migration tool
import * as schema from "../../../server/db/schema";
import { parseApiEnv } from "../config/env";

// A token instead of a class: the Drizzle client is a plain object, so Nest can't use its type as the key
export const DB = Symbol("DB");
const SQL = Symbol("SQL");

export type Db = ReturnType<typeof drizzle<typeof schema>>;

// @Global: every module can inject DB without importing this one, like a provide() at the app root
@Global()
@Module({
  providers: [
    {
      provide: SQL,
      // postgres-js connects on the first query, so building the app (tests, the OpenAPI export)
      // doesn't need a running database
      useFactory: () => postgres(parseApiEnv().DATABASE_URL, { max: 10, idle_timeout: 20, prepare: false }),
    },
    {
      provide: DB,
      useFactory: (sql: postgres.Sql) => drizzle(sql, { schema }),
      inject: [SQL],
    },
  ],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(SQL) private readonly sql: postgres.Sql) {}

  // Closes the pool on app.close(), so tests and graceful shutdowns don't hang on open sockets
  async onApplicationShutdown() {
    await this.sql.end({ timeout: 5 });
  }
}
