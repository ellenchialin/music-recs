import swc from "unplugin-swc";
import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/main.ts"],
  format: ["esm"],
  platform: "node",
  target: "node24",
  // Bundles our own code, including server/db/schema.ts from the Nuxt app, so the shared schema
  // needs no package of its own. node_modules stay external
  bundle: true,
  clean: true,
  sourcemap: true,
  esbuildPlugins: [swc.esbuild()],
});
