import { describe, expect, it } from "vitest";
import { createMusicbrainzClient } from "./client";

function fakeFetch() {
  const requests: Request[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    requests.push(new Request(input, init));
    return new Response(JSON.stringify({ artists: [] }), { status: 200 });
  };
  return { fetch, requests };
}

const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;

describe("MusicBrainz client input size", () => {
  it("getArtists never asks for more than MusicBrainz's 100-result page", async () => {
    const { fetch, requests } = fakeFetch();
    await createMusicbrainzClient({ fetch }).getArtists(Array.from({ length: 500 }, (_, i) => uuid(i)));
    for (const r of requests) expect(Number(new URL(r.url).searchParams.get("limit"))).toBeLessThanOrEqual(100);
  });

  it("searchByTag does not send an empty tag query upstream", async () => {
    const { fetch, requests } = fakeFetch();
    await createMusicbrainzClient({ fetch }).searchByTag("   ");
    expect(requests).toHaveLength(0);
  });
});
