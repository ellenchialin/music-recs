// Records MusicBrainz's curated genre list (about 2,000 genres, one request) into
// server/musicbrainz/genres.json. The Taste Check picks its control genre only from tags on this
// list: MusicBrainz tags are free-form, and "british" or "male vocalists" would make a poor
// comparison. Run by hand now and then: pnpm record:genres. No key needed
import { writeFile } from "node:fs/promises";
import { USER_AGENT } from "../shared/user-agent";

const url = "https://musicbrainz.org/ws/2/genre/all?fmt=txt";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let res = await fetch(url, { headers: { "user-agent": USER_AGENT } });
// Over its rate limit MusicBrainz answers 503; a few seconds later it usually works
for (let retry = 0; res.status === 503 && retry < 3; retry++) {
  await sleep(5000);
  res = await fetch(url, { headers: { "user-agent": USER_AGENT } });
}
if (!res.ok) throw new Error(`MusicBrainz genre list: HTTP ${res.status}`);

const genres = [...new Set((await res.text()).split("\n").map((line) => line.trim()).filter(Boolean))].sort();
if (genres.length < 500) throw new Error(`Only ${genres.length} genres: not the full list?`);
await writeFile(new URL("../server/musicbrainz/genres.json", import.meta.url), JSON.stringify(genres, null, 2) + "\n");
console.log(`genres.json: ${genres.length} genres`);
