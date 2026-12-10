import { expect, type APIResponse } from "@playwright/test";
import type { z } from "zod";
import { errorResponse } from "../../server/contracts/error";

// Checks real answers against the contracts in server/contracts/, which public/openapi.json is
// built from: the document can't drift from what the server sends

// A 200's JSON (the schemas are strict, so an undocumented field fails too)
export async function jsonOf<S extends z.ZodType>(response: APIResponse, schema: S): Promise<z.output<S>> {
  expect(response.status(), await response.text()).toBe(200);
  return schema.parse(await response.json());
}

export async function expectError(response: APIResponse, status: number) {
  expect(response.status()).toBe(status);
  expect(errorResponse.parse(await response.json()).statusCode).toBe(status);
}

// A Server-Sent Events answer: each "event: <name>\ndata: <json>" block must be an event the
// contract names, with data that matches its schema
export async function eventsOf(response: APIResponse, events: Record<string, z.ZodType>) {
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/event-stream");

  const blocks = (await response.text()).split("\n\n").filter((block) => block.trim());
  return blocks.map((block) => {
    const fields = new Map(block.split("\n").map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1).trim()]));
    const name = fields.get("event") ?? "";
    expect(Object.keys(events), `an event the contract doesn't name: ${block}`).toContain(name);
    return { event: name, data: events[name]!.parse(JSON.parse(fields.get("data") ?? "")) };
  });
}
