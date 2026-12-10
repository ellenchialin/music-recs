import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// Same rule as the Nuxt app: tests that touch a database always use music_test
const testDatabaseUrl = (process.env.TEST_DATABASE_URL ??= "postgres://app:app@localhost:5434/music_test");
// Redis database 1, not 0: the tests empty it, and the dev worker's jobs live in 0
const testRedisUrl = (process.env.TEST_REDIS_URL ??= "redis://localhost:6380/1");

export default defineConfig({
  // SWC instead of esbuild, for the decorator metadata Nest's dependency injection reads
  plugins: [swc.vite()],
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "api-unit",
          include: ["src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "api-int",
          include: ["test/**/*.int.test.ts"],
          environment: "node",
          globalSetup: ["../tests/setup/db-global-setup.ts"],
          fileParallelism: false,
          env: { DATABASE_URL: testDatabaseUrl, TEST_DATABASE_URL: testDatabaseUrl, REDIS_URL: testRedisUrl },
        },
      },
    ],
  },
});
