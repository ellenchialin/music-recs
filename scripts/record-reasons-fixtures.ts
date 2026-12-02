// Asks Claude for real recommendation reasons, prints them for a quality check, and records the
// first raw response as a test fixture. Costs a fraction of a cent per list. Run by hand when the
// prompt changes: pnpm record:reasons (needs ANTHROPIC_API_KEY in .env, and pnpm db:up; uses the
// dev database's cache, and MusicBrainz and ListenBrainz for anything it doesn't have)
import { mkdir, writeFile } from "node:fs/promises";
import { getDb } from "../server/db/client";
import { createItunesClient } from "../server/itunes/client";
import { createListenbrainzClient } from "../server/listenbrainz/client";
import { REASONS_MODEL, createReasonsWriter } from "../server/llm/reasons-writer";
import { createMusicbrainzClient } from "../server/musicbrainz/client";
import { searchArtistSuggestions } from "../server/services/artist-search";
import { budgetedListenbrainzFetch, budgetedMusicbrainzFetch } from "../server/services/external-budget";
import { promptInput } from "../server/services/reasons";
import { getRecommendations } from "../server/services/recommendations";
import { parseLlmEnv } from "../server/utils/env";

const outDir = new URL("../server/llm/fixtures/", import.meta.url);

// Well-known, mixed and lesser-known seeds, to see whether it stays specific or says null
const seedSets = [["Tame Impala"], ["Kokoroko"], ["Khruangbin", "Mitski"], ["Radiohead"], ["Nubya Garcia"], ["Big Thief"]];

const { apiKey } = parseLlmEnv();
if (!apiKey) throw new Error("Set ANTHROPIC_API_KEY in .env first");
const db = getDb();
// The site-wide budgets (not a visitor's allowance): they space requests out and retry MusicBrainz's 503s
const budget = { db, now: () => new Date() };
const deps = {
  db,
  musicbrainz: createMusicbrainzClient({ fetch: budgetedMusicbrainzFetch(budget) }),
  listenbrainz: createListenbrainzClient({ fetch: budgetedListenbrainzFetch(budget) }),
  itunes: createItunesClient(),
  now: new Date(),
};

// The first answer's raw event stream, as the API sent it
let recorded: unknown = null;
const recordingFetch = async (input: string | URL | Request, init?: RequestInit) => {
  const res = await fetch(input, init);
  recorded ??= { status: res.status, events: await res.clone().text() };
  return res;
};
const writer = createReasonsWriter({ apiKey, fetch: recordingFetch });

await mkdir(outDir, { recursive: true });
for (const [i, names] of seedSets.entries()) {
  // The top suggestion is the exact name match, as Enter takes it on the site
  const seeds = await Promise.all(
    names.map(async (name) => {
      const [top] = await searchArtistSuggestions(deps, name);
      if (!top) throw new Error(`MusicBrainz has no artist called ${name}`);
      return top.mbid;
    }),
  );
  const list = await getRecommendations(deps, { seeds, previews: "cached" });
  const records = list.recommendations.map((r) => ({ artist: r.artist, mbid: r.mbid!, sources: r.sources }));
  const input = await promptInput(deps, seeds, records);
  console.log(`\n## ${names.join(" + ")} (${REASONS_MODEL})`);
  for await (const { artist, reason } of writer.stream(input)) console.log(`- ${artist}: ${reason ?? "(null)"}`);
  if (i === 0) {
    await writeFile(new URL("reasons-tame-impala.json", outDir), JSON.stringify({ input, response: recorded }, null, 2) + "\n");
  }
}
await db.$client.end();
