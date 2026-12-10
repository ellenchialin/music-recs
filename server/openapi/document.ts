import { z } from "zod";
import { collectionResponse, collectionSongParams } from "../contracts/collection";
import { errorResponse } from "../contracts/error";

// The OpenAPI 3.1 document of the Nitro API, built from the same zod schemas the routes validate
// with. Nitro's own defineRouteMeta can't do this: it reads its argument as a literal at build
// time, so an imported zod schema comes out empty and every shape would be written twice.
// The document is committed as public/openapi.json (served at /openapi.json); a test fails when
// it is stale. Regenerate with `pnpm openapi`

type JsonSchema = Record<string, unknown>;
type Method = "get" | "put" | "post" | "delete";

type Parameter = { name: string; in: "path"; required: true; description?: string; schema: JsonSchema };
type Response = {
  description: string;
  headers?: Record<string, { description: string; schema: JsonSchema }>;
  content?: Record<string, { schema: JsonSchema }>;
};
type Operation = {
  operationId: string;
  tags: string[];
  summary: string;
  description?: string;
  security?: Record<string, string[]>[];
  parameters?: Parameter[];
  responses: Record<string, Response>;
};

// Shapes several answers share, under components.schemas
const components = { Collection: collectionResponse, Error: errorResponse };

type Route = {
  method: Method;
  // OpenAPI's form: {name} for a path parameter
  path: string;
  operationId: string;
  tag: string;
  summary: string;
  description?: string;
  params?: z.ZodType;
  // Reads the anonymous visitor cookie (and a write may set it)
  visitorCookie?: true;
  // A write that only our own pages may send (assertSameOrigin)
  sameOrigin?: true;
  ok: { description: string; schema: keyof typeof components };
  // Errors of this route only; 400, 403 and 429 follow from the fields above
  errors?: Record<number, string>;
};

const routes: Route[] = [
  {
    method: "get",
    path: "/api/collection",
    operationId: "getCollection",
    tag: "Collection",
    summary: "The visitor's saved songs",
    description: "Without a visitor cookie the answer is an empty collection. Reading never sets the cookie.",
    visitorCookie: true,
    ok: { description: "The collection", schema: "Collection" },
  },
  {
    method: "put",
    path: "/api/collection/songs/{artistMbid}",
    operationId: "saveSong",
    tag: "Collection",
    summary: "Save the artist's song: the Save half of the toggle",
    description:
      "Idempotent: saving an artist who is already saved changes nothing. The server copies the song from its own cache, so the client sends only the artist. Sets the visitor cookie if there is none.",
    params: collectionSongParams,
    visitorCookie: true,
    sameOrigin: true,
    ok: { description: "The collection, with the artist's song", schema: "Collection" },
    errors: { 409: "The collection is full", 422: "The artist has no cached song to save yet" },
  },
  {
    method: "delete",
    path: "/api/collection/songs/{artistMbid}",
    operationId: "removeSong",
    tag: "Collection",
    summary: "Remove the artist's song: the Saved half of the toggle",
    description: "Idempotent: an artist who isn't saved, or a visitor without a cookie, changes nothing.",
    params: collectionSongParams,
    visitorCookie: true,
    sameOrigin: true,
    ok: { description: "The collection, without the artist's song", schema: "Collection" },
  },
];

function jsonSchema(schema: z.ZodType, io: "input" | "output"): JsonSchema {
  const json: JsonSchema = z.toJSONSchema(schema, { io });
  delete json.$schema;
  return json;
}

const ref = (name: keyof typeof components) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: JsonSchema) => ({ "application/json": { schema } });
const error = (description: string): Response => ({ description, content: json(ref("Error")) });

// Requests are described as the client sends them ("input": before zod's transforms), answers as
// the server sends them ("output")
function pathParameters(schema: z.ZodType): Parameter[] {
  const { properties } = jsonSchema(schema, "input") as { properties: Record<string, JsonSchema> };
  return Object.entries(properties).map(([name, { description, ...rest }]) => ({
    name,
    in: "path",
    required: true,
    ...(typeof description === "string" ? { description } : {}),
    schema: rest,
  }));
}

function operation(route: Route): Operation {
  const responses: Record<string, Response> = { 200: { description: route.ok.description, content: json(ref(route.ok.schema)) } };
  if (route.params) responses[400] = error("The request doesn't match the parameters");
  if (route.sameOrigin) responses[403] = error("Sent from another site: writes are accepted only from the site's own pages");
  for (const [status, description] of Object.entries(route.errors ?? {})) responses[status] = error(description);
  // Every route is rate-limited per visitor
  responses[429] = {
    ...error("Too many requests"),
    headers: { "Retry-After": { description: "Seconds until the limit resets", schema: { type: "integer" } } },
  };

  return {
    operationId: route.operationId,
    tags: [route.tag],
    summary: route.summary,
    ...(route.description ? { description: route.description } : {}),
    // {} first: the cookie is optional
    ...(route.visitorCookie ? { security: [{}, { visitorCookie: [] }] } : {}),
    ...(route.params ? { parameters: pathParameters(route.params) } : {}),
    responses,
  };
}

export function buildOpenApiDocument() {
  const paths: Record<string, Partial<Record<Method, Operation>>> = {};
  for (const route of routes) (paths[route.path] ??= {})[route.method] = operation(route);

  return {
    openapi: "3.1.0",
    info: {
      title: "Music Recs API",
      version: "1.0.0",
      description:
        "The API behind the Music Recs site. Visitors are anonymous: an httpOnly cookie holds a random ID, and there are no accounts.",
    },
    tags: [{ name: "Collection", description: "One list of saved songs per visitor, one song per artist" }],
    paths,
    components: {
      schemas: Object.fromEntries(Object.entries(components).map(([name, schema]) => [name, jsonSchema(schema, "output")])),
      securitySchemes: {
        visitorCookie: {
          type: "apiKey",
          in: "cookie",
          name: "visitor_id",
          description: "A random visitor ID, set by the first write that needs one. httpOnly: pages never read it.",
        },
      },
    },
  };
}
