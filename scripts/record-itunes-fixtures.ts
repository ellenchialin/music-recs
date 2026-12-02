// Records real iTunes Search API responses as test fixtures. Run by hand when the API may have
// changed or a new case is needed: pnpm record:itunes
import { mkdir, writeFile } from "node:fs/promises";

const outDir = new URL("../server/itunes/fixtures/", import.meta.url);

// path defaults to "search"
const cases: { file: string; path?: string; params: Record<string, string> }[] = [
  // The first hit is the acoustic version, not the original
  { file: "search-radiohead-creep", params: { term: "Radiohead Creep", entity: "song", limit: "5", country: "TW" } },
  // The TW store says "Hikaru Utada"; MusicBrainz says 「宇多田ヒカル」
  { file: "search-utada-first-love", params: { term: "宇多田ヒカル First Love", entity: "song", limit: "5", country: "TW" } },
  { file: "search-no-results", params: { term: "zzqxnosuchsong4821", entity: "song", country: "TW" } },
  // v3 finds the artist first. A search by name alone returns songs titled "Jungle" by others, so
  // artists are searched as artists: six are called Jungle, three Steve Lacy. The US store answers
  // with English genre names, which are compared with MusicBrainz tags
  { file: "artists-jungle", params: { term: "Jungle", entity: "musicArtist", limit: "10", country: "US" } },
  { file: "artists-steve-lacy", params: { term: "Steve Lacy", entity: "musicArtist", limit: "10", country: "US" } },
  // Then that artist's songs by iTunes artist ID, most popular first. Several IDs fit in one call;
  // the jazz Steve Lacy (53698) shows songs by other artists featuring him, and a live version
  { file: "lookup-songs", path: "lookup", params: { id: "825833522,53698", entity: "song", limit: "10", country: "TW" } },
  // Bad parameter: HTTP 400 with errorMessage
  { file: "search-bad-request", params: { term: "x", entity: "nonsense" } },
];

await mkdir(outDir, { recursive: true });

// pnpm record:itunes <file> re-records just that case and leaves the other fixtures alone
const only = process.argv[2];

for (const { file, path = "search", params } of cases.filter((c) => !only || c.file === only)) {
  const url = new URL(`https://itunes.apple.com/${path}`);
  url.search = new URLSearchParams(params).toString();
  const res = await fetch(url);
  const fixture = { status: res.status, body: (await res.json()) as unknown };
  await writeFile(new URL(`${file}.json`, outDir), JSON.stringify(fixture, null, 2) + "\n");
  console.log(`${file}: HTTP ${res.status}`);
}
