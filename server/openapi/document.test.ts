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

describe("the OpenAPI document of the Nitro API", () => {
  const doc = buildOpenApiDocument();

  it("is a valid OpenAPI 3.2 document", async () => {
    // Checks the JSON as the file has it (a copy: the parser resolves $refs in place)
    const result = await validate(JSON.parse(JSON.stringify(doc)));

    expect(result.valid ? [] : result.errors).toEqual([]);
    // 3.2: the first version that can describe each event of a Server-Sent Events stream
    expect(doc.openapi).toBe("3.2.0");
  });

  it("documents every route under server/api", () => {
    expect(documentedRoutes(doc)).toEqual(routesOnDisk());
  });

  it("puts the artist in the toggle's path and answers with the whole collection", () => {
    const put = doc.paths["/api/collection/songs/{artistMbid}"]?.put;

    expect(put?.parameters).toEqual([
      expect.objectContaining({ name: "artistMbid", in: "path", required: true, schema: expect.objectContaining({ format: "uuid" }) }),
    ]);
    expect(put?.responses[200]?.content?.["application/json"]?.schema).toEqual({ $ref: "#/components/schemas/Collection" });
    expect(Object.keys(put?.responses ?? {}).sort()).toEqual(["200", "400", "403", "409", "422", "429"]);
  });

  it("takes the list's query as the page sends it: one seed or several", () => {
    const parameters = doc.paths["/api/recommendations"]?.get?.parameters ?? [];

    expect(parameters.map(({ name, in: where, required }) => ({ name, in: where, required }))).toEqual([
      { name: "seed", in: "query", required: true },
      { name: "exclude", in: "query", required: false },
      { name: "popularity", in: "query", required: false },
    ]);
  });

  it("describes a JSON request body", () => {
    const body = doc.paths["/api/blind-tests"]?.post?.requestBody;

    expect(body?.required).toBe(true);
    expect(body?.content["application/json"]?.schema).toMatchObject({ properties: { seeds: { type: "array" } }, required: ["seeds"] });
  });

  it("describes each event a stream can send, and the JSON in its data", () => {
    const stream = doc.paths["/api/previews"]?.get?.responses[200]?.content?.["text/event-stream"];
    const events = (stream?.itemSchema?.oneOf ?? []) as { properties: { event: { const: string }; data: { contentMediaType: string } } }[];

    expect(events.map((e) => e.properties.event.const)).toEqual(["preview", "done"]);
    expect(events.every((e) => e.properties.data.contentMediaType === "application/json")).toBe(true);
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
