import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validate } from "@readme/openapi-parser";
import { describe, expect, it } from "vitest";
import { buildOpenApiDocument } from "./document";

const apiDir = fileURLToPath(new URL("../api", import.meta.url));

// server/api/collection/songs/[artistMbid].put.ts → "PUT /api/collection/songs/{artistMbid}"
function routesOnDisk(): string[] {
  return readdirSync(apiDir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts"))
    .map((file) => {
      const [, route, method] = file.match(/^(.*)\.(get|post|put|delete)\.ts$/)!;
      const path = `/api/${route}`.replace(/\/index$/, "").replace(/\[(\w+)\]/g, "{$1}");
      return `${method!.toUpperCase()} ${path}`;
    })
    .sort();
}

function documentedRoutes(doc: ReturnType<typeof buildOpenApiDocument>): string[] {
  return Object.entries(doc.paths)
    .flatMap(([path, operations]) => Object.keys(operations).map((method) => `${method.toUpperCase()} ${path}`))
    .sort();
}

// Routes Part 3b will document. The list may only shrink
const NOT_DOCUMENTED_YET = [
  "GET /api/artists/known",
  "GET /api/artists/search",
  "GET /api/previews",
  "GET /api/reasons",
  "GET /api/recommendations",
  "GET /api/stats",
  "POST /api/blind-tests",
  "POST /api/blind-tests/{id}/ratings",
  "POST /api/describe",
];

describe("the OpenAPI document of the Nitro API", () => {
  const doc = buildOpenApiDocument();

  it("is a valid OpenAPI 3.1 document", async () => {
    // Checks the JSON as the file has it (a copy: the parser resolves $refs in place)
    const result = await validate(JSON.parse(JSON.stringify(doc)));

    expect(result.valid ? [] : result.errors).toEqual([]);
    expect(doc.openapi).toBe("3.1.0");
  });

  it("documents every route under server/api, apart from the ones not done yet", () => {
    const documented = documentedRoutes(doc);

    expect([...documented, ...NOT_DOCUMENTED_YET].sort()).toEqual(routesOnDisk());
    // A route that gets documented leaves the list
    expect(documented.filter((route) => NOT_DOCUMENTED_YET.includes(route))).toEqual([]);
  });

  it("puts the artist in the toggle's path and answers with the whole collection", () => {
    const put = doc.paths["/api/collection/songs/{artistMbid}"]?.put;

    expect(put?.parameters).toEqual([
      expect.objectContaining({ name: "artistMbid", in: "path", required: true, schema: expect.objectContaining({ format: "uuid" }) }),
    ]);
    expect(put?.responses[200]?.content?.["application/json"]?.schema).toEqual({ $ref: "#/components/schemas/Collection" });
    expect(Object.keys(put?.responses ?? {}).sort()).toEqual(["200", "400", "403", "409", "422", "429"]);
  });

  it("says which routes read the visitor cookie and that it is optional", () => {
    const get = doc.paths["/api/collection"]?.get;

    expect(doc.components.securitySchemes.visitorCookie).toMatchObject({ type: "apiKey", in: "cookie", name: "visitor_id" });
    expect(get?.security).toEqual([{}, { visitorCookie: [] }]);
  });

  it("tells a client when to retry after 429", () => {
    const tooMany = doc.paths["/api/collection"]?.get?.responses[429];

    expect(tooMany?.headers).toHaveProperty("Retry-After");
  });

  // A file snapshot, served as /openapi.json. CI fails when a contract changes but the file wasn't
  // regenerated: `pnpm openapi`
  it("matches the committed public/openapi.json", async () => {
    await expect(`${JSON.stringify(doc, null, 2)}\n`).toMatchFileSnapshot("../../public/openapi.json");
  });
});
