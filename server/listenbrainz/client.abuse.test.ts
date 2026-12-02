import { describe, expect, it } from "vitest";
import { createListenbrainzClient } from "./client";

const MBID = "42dd1862-7255-47ed-8584-651abce3bf53";

function fakeFetch() {
  const requests: Request[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    requests.push(new Request(input, init));
    return new Response("[]", { status: 200 });
  };
  return { fetch, requests };
}

const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;

describe("ListenBrainz client input from visitors (seed MBIDs travel in URLs)", () => {
  it("getSimilar does not send a value that is not an MBID upstream", async () => {
    const { fetch, requests } = fakeFetch();
    await createListenbrainzClient({ fetch }).getSimilar(["not-a-uuid", "../../1/user/x"]);
    expect(requests).toHaveLength(0);
  });

  it("getSimilar sends each seed once", async () => {
    const { fetch, requests } = fakeFetch();
    await createListenbrainzClient({ fetch }).getSimilar(Array(50).fill(MBID));
    expect(new URL(requests[0]!.url).searchParams.getAll("artist_mbids")).toHaveLength(1);
  });

  it("getSimilar caps how many seeds one call can carry", async () => {
    const { fetch, requests } = fakeFetch();
    await createListenbrainzClient({ fetch }).getSimilar(Array.from({ length: 2000 }, (_, i) => uuid(i)));
    expect(requests[0]!.url.length).toBeLessThan(8192);
  });

  it("getPopularity does not POST values that are not MBIDs", async () => {
    const { fetch, requests } = fakeFetch();
    await createListenbrainzClient({ fetch }).getPopularity(["x".repeat(100_000)]);
    expect(requests).toHaveLength(0);
  });
});
