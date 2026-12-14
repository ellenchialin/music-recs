import { z } from "zod";
import { artistQuery, suggestionsResponse } from "../contracts/artists";
import { blindTestRequest, blindTestResponse, ratingsParams, ratingsRequest, ratingsResponse, statsResponse } from "../contracts/blind-tests";
import { collectionResponse, collectionSongParams } from "../contracts/collection";
import { describeEvents, describeRequest } from "../contracts/describe";
import { errorResponse } from "../contracts/error";
import { trendingResponse } from "../contracts/trending";
import { previewEvents, previewsQuery, reasonsEvents, reasonsQuery, recommendationsQuery, recommendationsResponse } from "../contracts/recommendations";

// The OpenAPI document of the Nitro API, built from the same zod schemas the routes validate
// with. Nitro's own defineRouteMeta can't do this: it reads its argument as a literal at build
// time, so an imported zod schema comes out empty and every shape would be written twice.
// The document is committed as public/openapi.json (served at /openapi.json); a test fails when
// it is stale. Regenerate with `pnpm openapi`

type JsonSchema = Record<string, unknown>;
type Method = "get" | "put" | "post" | "delete";
type Events = Record<string, z.ZodType>;

type Parameter = { name: string; in: "path" | "query"; required: boolean; description?: string; schema: JsonSchema };
type Response = {
  description: string;
  headers?: Record<string, { description: string; schema: JsonSchema }>;
  // schema for one JSON value; itemSchema for each item of a stream (OpenAPI 3.2)
  content?: Record<string, { schema?: JsonSchema; itemSchema?: JsonSchema }>;
};
type Operation = {
  operationId: string;
  tags: string[];
  summary: string;
  description?: string;
  security?: Record<string, string[]>[];
  parameters?: Parameter[];
  requestBody?: { required: true; content: Record<string, { schema: JsonSchema }> };
  responses: Record<string, Response>;
};

// Answers with a name, under components.schemas
const components = {
  Suggestions: suggestionsResponse,
  Recommendations: recommendationsResponse,
  BlindTest: blindTestResponse,
  BlindTestReveal: ratingsResponse,
  Stats: statsResponse,
  Trending: trendingResponse,
  Collection: collectionResponse,
  Error: errorResponse,
};

type Route = {
  method: Method;
  // OpenAPI's form: {name} for a path parameter
  path: string;
  operationId: string;
  tag: string;
  summary: string;
  description?: string;
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  // Reads the anonymous visitor cookie (and a write may set it)
  visitorCookie?: true;
  // A write that only our own pages may send (assertSameOrigin)
  sameOrigin?: true;
  // A JSON answer, or a Server-Sent Events stream
  ok: { description: string } & ({ schema: keyof typeof components } | { events: Events });
  // Errors of this route only; 400, 403 and 429 follow from the fields above
  errors?: Record<number, string>;
};

const UPSTREAM = "Music data is unavailable (MusicBrainz, ListenBrainz or iTunes failed)";

const routes: Route[] = [
  {
    method: "get",
    path: "/api/artists/known",
    operationId: "searchKnownArtists",
    tag: "Artists",
    summary: "Artists already in our cache whose name starts with the text",
    description: "Answers in milliseconds, from our own database; the autocomplete shows these while the MusicBrainz search runs.",
    query: artistQuery,
    ok: { description: "Matching artists", schema: "Suggestions" },
  },
  {
    method: "get",
    path: "/api/artists/search",
    operationId: "searchArtists",
    tag: "Artists",
    summary: "Search MusicBrainz for artists",
    description: "Cached for a day by the normalized text. MusicBrainz allows one request a second for the whole site.",
    query: artistQuery,
    ok: { description: "Matching artists", schema: "Suggestions" },
    errors: { 502: UPSTREAM },
  },
  {
    method: "get",
    path: "/api/recommendations",
    operationId: "getRecommendations",
    tag: "Recommendations",
    summary: "Artists similar to the seeds, each with a song",
    description:
      "Answers as soon as the list is known: cards whose preview isn't cached have preview.status pending; ask GET /api/previews for them.",
    query: recommendationsQuery,
    ok: { description: "The list", schema: "Recommendations" },
    errors: { 404: "MusicBrainz doesn't know a seed (merged or deleted)", 502: UPSTREAM },
  },
  {
    method: "get",
    path: "/api/previews",
    operationId: "streamPreviews",
    tag: "Recommendations",
    summary: "The pending previews of a page's records, as each lookup finishes",
    description: "Costs one request per artist against the rate limit.",
    query: previewsQuery,
    ok: { description: "A stream of preview events, then done", events: previewEvents },
  },
  {
    method: "get",
    path: "/api/reasons",
    operationId: "streamReasons",
    tag: "Recommendations",
    summary: "Why each record fits the seeds, written by Claude",
    description: "The same query as GET /api/recommendations, plus first: the record on screen, written first.",
    query: reasonsQuery,
    ok: { description: "A stream of reason events, then done or stopped", events: reasonsEvents },
  },
  {
    method: "post",
    path: "/api/describe",
    operationId: "describeVibe",
    tag: "Vibe agent",
    summary: "An agent that turns a description into artists to start from",
    description: "Streams each lookup the agent makes, then its suggestion. Each run costs, so only the site's own pages may call it.",
    body: describeRequest,
    sameOrigin: true,
    ok: { description: "A stream of step events, then suggestion and done, or stopped", events: describeEvents },
  },
  {
    method: "post",
    path: "/api/blind-tests",
    operationId: "createBlindTest",
    tag: "Taste Check",
    summary: "Start a blind test round: two recommended songs and one control song",
    description: "Sets the visitor cookie if there is none: the round belongs to the visitor.",
    body: blindTestRequest,
    visitorCookie: true,
    sameOrigin: true,
    ok: { description: "The round", schema: "BlindTest" },
    errors: { 404: "MusicBrainz doesn't know a seed", 422: "Not enough songs with previews for these artists", 502: UPSTREAM },
  },
  {
    method: "post",
    path: "/api/blind-tests/{id}/ratings",
    operationId: "rateBlindTest",
    tag: "Taste Check",
    summary: "Rate a round's three songs and see which were recommended",
    params: ratingsParams,
    body: ratingsRequest,
    visitorCookie: true,
    sameOrigin: true,
    ok: { description: "The round revealed", schema: "BlindTestReveal" },
    errors: { 404: "No such round for this visitor", 409: "Already rated" },
  },
  {
    method: "get",
    path: "/api/stats",
    operationId: "getStats",
    tag: "Taste Check",
    summary: "How recommended songs rate against control songs, over all visitors",
    ok: { description: "The results", schema: "Stats" },
  },
  {
    method: "get",
    path: "/api/trending",
    operationId: "getTrending",
    tag: "Collection",
    summary: "The songs saved most of all time, over all visitors",
    ok: { description: "At most 10 songs, each saved by at least two visitors", schema: "Trending" },
  },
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

// Requests are described as the client sends them ("input": before zod's transforms, so ?seed=
// is one ID or several), answers as the server sends them ("output")
function parameters(schema: z.ZodType, where: "path" | "query"): Parameter[] {
  const { properties, required = [] } = jsonSchema(schema, "input") as { properties: Record<string, JsonSchema>; required?: string[] };
  return Object.entries(properties).map(([name, { description, ...rest }]) => ({
    name,
    in: where,
    required: where === "path" || required.includes(name),
    ...(typeof description === "string" ? { description } : {}),
    schema: rest,
  }));
}

// Each SSE event is "event: <name>" plus "data: <JSON>". OpenAPI 3.2's itemSchema describes one
// event; contentSchema says what the JSON inside data holds
function eventStream(events: Events): JsonSchema {
  return {
    oneOf: Object.entries(events).map(([name, schema]) => {
      const { description, ...data } = jsonSchema(schema, "output");
      return {
        type: "object",
        ...(typeof description === "string" ? { description } : {}),
        properties: {
          event: { const: name },
          data: { type: "string", contentMediaType: "application/json", contentSchema: data },
        },
        required: ["event", "data"],
      };
    }),
  };
}

function operation(route: Route): Operation {
  const ok: Response =
    "events" in route.ok
      ? { description: route.ok.description, content: { "text/event-stream": { itemSchema: eventStream(route.ok.events) } } }
      : { description: route.ok.description, content: json(ref(route.ok.schema)) };
  const responses: Record<string, Response> = { 200: ok };
  if (route.params || route.query || route.body) responses[400] = error("The request doesn't match the parameters or body");
  if (route.sameOrigin) responses[403] = error("Sent from another site: writes are accepted only from the site's own pages");
  for (const [status, description] of Object.entries(route.errors ?? {})) responses[status] = error(description);
  // Every route is rate-limited per visitor
  responses[429] = {
    ...error("Too many requests"),
    headers: { "Retry-After": { description: "Seconds until the limit resets", schema: { type: "integer" } } },
  };

  const params = [
    ...(route.params ? parameters(route.params, "path") : []),
    ...(route.query ? parameters(route.query, "query") : []),
  ];
  return {
    operationId: route.operationId,
    tags: [route.tag],
    summary: route.summary,
    ...(route.description ? { description: route.description } : {}),
    // {} first: the cookie is optional
    ...(route.visitorCookie ? { security: [{}, { visitorCookie: [] }] } : {}),
    ...(params.length ? { parameters: params } : {}),
    ...(route.body ? { requestBody: { required: true as const, content: json(jsonSchema(route.body, "input")) } } : {}),
    responses: Object.fromEntries(Object.entries(responses).sort(([a], [b]) => Number(a) - Number(b))),
  };
}

export function buildOpenApiDocument() {
  const paths: Record<string, Partial<Record<Method, Operation>>> = {};
  for (const route of routes) (paths[route.path] ??= {})[route.method] = operation(route);

  return {
    // 3.2 rather than 3.1: itemSchema, for the Server-Sent Events streams
    openapi: "3.2.0",
    info: {
      title: "Music Recs API",
      version: "1.0.0",
      description:
        "The API behind the Music Recs site. Artists are MusicBrainz IDs (MBIDs). Visitors are anonymous: an httpOnly cookie holds a random ID, and there are no accounts.",
    },
    tags: [
      { name: "Artists", description: "Finding the artists to start from" },
      { name: "Recommendations", description: "Similar artists, their songs and why they fit" },
      { name: "Vibe agent", description: "Describe a sound; an agent picks artists to start from" },
      { name: "Taste Check", description: "A blind test of the recommendations against control songs" },
      { name: "Collection", description: "One list of saved songs per visitor, one song per artist" },
    ],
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
