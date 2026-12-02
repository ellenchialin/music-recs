// Records real ListenBrainz responses as test fixtures. Run by hand when the API may have changed or a
// new case is needed: pnpm record:listenbrainz. No key needed; one call a second per their rules
import { mkdir, writeFile } from "node:fs/promises";
import { USER_AGENT } from "../shared/user-agent";

const outDir = new URL("../server/listenbrainz/fixtures/", import.meta.url);

const NUBYA_GARCIA = "42dd1862-7255-47ed-8584-651abce3bf53";
const JUNGLE = "6bbb3983-ce8a-4971-96e0-7cae73268fc4";
// The E2E tests' seed artist
const RADIOHEAD = "a74b1b7f-71a5-4011-9441-d0b5e4122711";
const SOMBR = "502cf908-9921-48bc-bf0e-265c881c0156"; // on MusicBrainz, no ListenBrainz similarity yet
const ALGORITHM = "session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30";

const similar = (...mbids: string[]) => {
  const url = new URL("https://labs.api.listenbrainz.org/similar-artists/json");
  for (const mbid of mbids) url.searchParams.append("artist_mbids", mbid);
  url.searchParams.set("algorithm", ALGORITHM);
  return url;
};

const cases: { file: string; request: () => Request }[] = [
  { file: "similar-two-artists", request: () => new Request(similar(NUBYA_GARCIA, JUNGLE)) },
  { file: "similar-radiohead", request: () => new Request(similar(RADIOHEAD)) },
  { file: "similar-no-data", request: () => new Request(similar(SOMBR)) },
  { file: "similar-bad-mbid", request: () => new Request(similar("not-a-uuid")) },
  {
    file: "popularity-three-artists",
    request: () =>
      new Request("https://api.listenbrainz.org/1/popularity/artist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ artist_mbids: [NUBYA_GARCIA, JUNGLE, SOMBR] }),
      }),
  },
];
// pnpm record:listenbrainz <file> re-records just that case and leaves the other fixtures alone
const only = process.argv[2];

await mkdir(outDir, { recursive: true });

for (const { file, request } of cases.filter((c) => !only || c.file === only)) {
  const req = request();
  req.headers.set("user-agent", USER_AGENT);
  const res = await fetch(req);
  const text = await res.text();
  // Errors from the labs host are HTML pages, so keep non-JSON bodies as text
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // keep the text
  }
  await writeFile(new URL(`${file}.json`, outDir), JSON.stringify({ status: res.status, body }, null, 2) + "\n");
  console.log(`${file}: HTTP ${res.status}`);
  await new Promise((resolve) => setTimeout(resolve, 1100));
}
