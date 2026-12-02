import { getDb } from "../db/client";
import { createItunesClient } from "../itunes/client";
import { createLastfmClient } from "../lastfm/client";
import { createListenbrainzClient } from "../listenbrainz/client";
import { createMusicbrainzClient } from "../musicbrainz/client";
import { createReasonsWriter } from "../llm/reasons-writer";
import { createTasteModel } from "../llm/taste-model";
import { parseLastfmEnv, parseLlmEnv } from "../utils/env";
import type { ReasonsWriter } from "./reasons";
import type { TasteModel } from "./taste-agent";
import { budgetedListenbrainzFetch, visitorMusicbrainzFetch, withItunesBudget, withLastfmBudget } from "./external-budget";

// Real clients, created on first use and wrapped in the site-wide budgets.
// Tests pass fakes to the services instead

let lastfm: ReturnType<typeof createLastfmClient> | undefined;
let itunes: ReturnType<typeof createItunesClient> | undefined;
let listenbrainz: ReturnType<typeof createListenbrainzClient> | undefined;

const budgetDeps = () => ({ db: getDb(), now: () => new Date() });

export function getLastfmClient() {
  lastfm ??= withLastfmBudget(createLastfmClient({ apiKey: parseLastfmEnv().LASTFM_API_KEY }), budgetDeps());
  return lastfm;
}

export function getItunesClient() {
  itunes ??= withItunesBudget(createItunesClient(), budgetDeps());
  return itunes;
}

// One per request, for the visitor it serves: every request, batch or retry takes from that
// visitor's share and from the site-wide budget (external-budget.ts). Creating one is cheap
export function getMusicbrainzClient(visitor: string) {
  return createMusicbrainzClient({ fetch: visitorMusicbrainzFetch(budgetDeps(), visitor) });
}

export function getListenbrainzClient() {
  listenbrainz ??= createListenbrainzClient({ fetch: budgetedListenbrainzFetch(budgetDeps()) });
  return listenbrainz;
}

// Everything the v3 services need, for one visitor's request
export function v3Deps(visitor: string) {
  return { db: getDb(), musicbrainz: getMusicbrainzClient(visitor), listenbrainz: getListenbrainzClient(), itunes: getItunesClient(), now: new Date() };
}

// null without ANTHROPIC_API_KEY: reasons are optional. The daily cap lives in streamReasons
let reasonsWriter: ReasonsWriter | null | undefined;
export function getReasonsWriter(): ReasonsWriter | null {
  if (reasonsWriter === undefined) {
    const { apiKey } = parseLlmEnv();
    reasonsWriter = apiKey ? createReasonsWriter({ apiKey }) : null;
  }
  return reasonsWriter;
}

// null without ANTHROPIC_API_KEY: describing a sound is optional. The daily cap lives in runTasteAgent
let tasteModel: TasteModel | null | undefined;
export function getTasteModel(): TasteModel | null {
  if (tasteModel === undefined) {
    const { apiKey } = parseLlmEnv();
    tasteModel = apiKey ? createTasteModel({ apiKey }) : null;
  }
  return tasteModel;
}
