import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule, type ApiResponseSchemaHost, type OpenAPIObject } from "@nestjs/swagger";
import { z } from "zod";

// @nestjs/swagger doesn't export SchemaObject itself
type SchemaObject = ApiResponseSchemaHost["schema"];

// Turns a zod schema into an OpenAPI schema, so the same schema validates at runtime and documents
// the route; there is no second, hand-written description to drift out of date
export function openApiSchema(schema: z.ZodType): SchemaObject {
  return z.toJSONSchema(schema, { target: "openapi-3.0" }) as SchemaObject;
}

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle("Music Recs worker")
    .setDescription("The background worker for Music Recs: job queues that call MusicBrainz at its pace, warm the caches and compute trending. Not a public API; visitors talk only to the Nuxt app.")
    .setVersion("1")
    .build();
  return SwaggerModule.createDocument(app, config);
}

export function serveSwaggerUi(app: INestApplication) {
  SwaggerModule.setup("docs", app, () => buildOpenApiDocument(app), { jsonDocumentUrl: "docs/openapi.json" });
}
