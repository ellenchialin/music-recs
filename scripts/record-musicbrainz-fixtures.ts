// Records real MusicBrainz responses as test fixtures. Run by hand when the API may have changed or a
// new case is needed: pnpm record:musicbrainz. No key needed; MusicBrainz allows one request a second
// per IP and answers 503 above it, so this waits between cases and retries a 503
import { mkdir, writeFile } from "node:fs/promises";
import { USER_AGENT } from "../shared/user-agent";

const outDir = new URL("../server/musicbrainz/fixtures/", import.meta.url);

const NUBYA_GARCIA = "42dd1862-7255-47ed-8584-651abce3bf53";
const JUNGLE = "6bbb3983-ce8a-4971-96e0-7cae73268fc4";
const UTADA = "b539e453-c4fe-47e3-8a07-8517eac74429";
const MOSES_BOYD = "90c07789-6d90-4b86-9780-0a954cc4469c";

// One artist with its links; Apple Music's page gives the iTunes artist ID
const links = (mbid: string) => {
  const url = new URL(`https://musicbrainz.org/ws/2/artist/${mbid}`);
  url.search = new URLSearchParams({ inc: "url-rels", fmt: "json" }).toString();
  return url;
};

const search = (query: string, limit: number) => {
  const url = new URL("https://musicbrainz.org/ws/2/artist");
  url.search = new URLSearchParams({ query, limit: String(limit), fmt: "json" }).toString();
  return url;
};

const cases: { file: string; url: URL }[] = [
  // "Jungle" ranks Jungle Brothers first; the disambiguation line tells them apart
  { file: "search-jungle", url: search("jungle", 5) },
  { file: "search-no-results", url: search("zzqx no such artist 4821", 5) },
  { file: "artists-by-mbid", url: search(`arid:${NUBYA_GARCIA} OR arid:${JUNGLE} OR arid:${UTADA}`, 3) },
  { file: "artists-by-tag", url: search('tag:"spiritual jazz"', 10) },
  { file: "links-jungle", url: links(JUNGLE) },
  // No Apple Music link (checked 2026-12-02)
  { file: "links-moses-boyd", url: links(MOSES_BOYD) },
];
// pnpm record:musicbrainz <file> re-records just that case and leaves the other fixtures alone
const only = process.argv[2];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

await mkdir(outDir, { recursive: true });

for (const { file, url } of cases.filter((c) => !only || c.file === only)) {
  let res = await fetch(url, { headers: { "user-agent": USER_AGENT } });
  for (let retry = 0; res.status === 503 && retry < 3; retry++) {
    await sleep(5000);
    res = await fetch(url, { headers: { "user-agent": USER_AGENT } });
  }
  const body = (await res.json()) as unknown;
  await writeFile(new URL(`${file}.json`, outDir), JSON.stringify({ status: res.status, body }, null, 2) + "\n");
  console.log(`${file}: HTTP ${res.status}`);
  await sleep(2000);
}
