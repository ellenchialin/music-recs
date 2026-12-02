import { describe, expect, it } from "vitest";
import { USER_AGENT } from "../../shared/user-agent";
import byMbid from "./fixtures/artists-by-mbid.json";
import byTag from "./fixtures/artists-by-tag.json";
import linksJungle from "./fixtures/links-jungle.json";
import linksMosesBoyd from "./fixtures/links-moses-boyd.json";
import jungle from "./fixtures/search-jungle.json";
import noResults from "./fixtures/search-no-results.json";
import { MusicbrainzError, createMusicbrainzClient } from "./client";

const NUBYA_GARCIA = "42dd1862-7255-47ed-8584-651abce3bf53";
const JUNGLE = "6bbb3983-ce8a-4971-96e0-7cae73268fc4";
const UTADA = "b539e453-c4fe-47e3-8a07-8517eac74429";

function fakeFetch(status: number, body: unknown) {
  const requests: Request[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    requests.push(new Request(input, init));
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(text, { status });
  };
  return { fetch, requests };
}

// What Node's fetch throws when the other side drops the connection (seen live, 2026-12-02)
const dropped = () => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }) });

const query = (req: Request) => new URL(req.url).searchParams.get("query");

describe("searchArtists", () => {
  it("returns each match with its disambiguation, so same-name artists can be told apart", async () => {
    const { fetch } = fakeFetch(200, jungle.body);
    const client = createMusicbrainzClient({ fetch });

    const artists = await client.searchArtists("jungle");

    expect(artists.slice(0, 2)).toEqual([
      { mbid: JUNGLE, name: "Jungle", disambiguation: "London modern soul collective", score: 100 },
      expect.objectContaining({ name: "Jungle Brothers", disambiguation: "US hip hop group" }),
    ]);
  });

  it("searches the visitor's words as plain text, escaping Lucene syntax so it can't change the query", async () => {
    const { fetch, requests } = fakeFetch(200, jungle.body);
    const client = createMusicbrainzClient({ fetch });

    await client.searchArtists('AC/DC arid:123 OR "x"*');

    expect(query(requests[0]!)).toBe('AC\\/DC arid\\:123 or \\"x\\"\\*');
  });

  it("drops special-purpose entries and weak matches", async () => {
    const { fetch } = fakeFetch(200, noResults.body);
    const client = createMusicbrainzClient({ fetch });

    expect(await client.searchArtists("zzqx no such artist 4821")).toEqual([]);
  });

  it("makes no call for a blank query", async () => {
    const { fetch, requests } = fakeFetch(200, jungle.body);
    const client = createMusicbrainzClient({ fetch });

    expect(await client.searchArtists("   ")).toEqual([]);
    expect(requests).toHaveLength(0);
  });
});

describe("getArtists", () => {
  it("looks up several artists in one call, with their tags most-voted first", async () => {
    const { fetch, requests } = fakeFetch(200, byMbid.body);
    const client = createMusicbrainzClient({ fetch });

    const artists = await client.getArtists([NUBYA_GARCIA, JUNGLE, UTADA]);

    expect(requests).toHaveLength(1);
    expect(query(requests[0]!)).toBe(`arid:${NUBYA_GARCIA} OR arid:${JUNGLE} OR arid:${UTADA}`);
    expect(new URL(requests[0]!.url).searchParams.get("limit")).toBe("3");
    expect(artists.get(NUBYA_GARCIA)).toMatchObject({ name: "Nubya Garcia", tags: expect.arrayContaining(["jazz"]) });
    const utada = artists.get(UTADA)!;
    expect(utada.tags.length).toBeGreaterThan(0);
    expect(artists.size).toBe(3);
  });

  it("ignores anything that isn't an MBID, so it can't reach the query", async () => {
    const { fetch, requests } = fakeFetch(200, byMbid.body);
    const client = createMusicbrainzClient({ fetch });

    await client.getArtists([NUBYA_GARCIA, "x OR tag:rock"]);

    expect(query(requests[0]!)).toBe(`arid:${NUBYA_GARCIA}`);
  });

  it("makes no call for no MBIDs", async () => {
    const { fetch, requests } = fakeFetch(200, byMbid.body);
    const client = createMusicbrainzClient({ fetch });

    expect((await client.getArtists([])).size).toBe(0);
    expect(requests).toHaveLength(0);
  });
});

describe("searchByTag", () => {
  it("finds artists carrying a tag, quoting the tag", async () => {
    const { fetch, requests } = fakeFetch(200, byTag.body);
    const client = createMusicbrainzClient({ fetch });

    const artists = await client.searchByTag("spiritual jazz", { limit: 10 });

    expect(query(requests[0]!)).toBe('tag:"spiritual jazz"');
    expect(artists.map((a) => a.name)).toContain("John Coltrane");
  });
});

describe("getAppleMusicArtistId", () => {
  it("reads the iTunes artist ID from the artist's Apple Music link", async () => {
    const { fetch, requests } = fakeFetch(200, linksJungle.body);

    expect(await createMusicbrainzClient({ fetch }).getAppleMusicArtistId(JUNGLE)).toBe(825833522);
    const url = new URL(requests[0]!.url);
    expect(url.pathname).toBe(`/ws/2/artist/${JUNGLE}`);
    expect(url.searchParams.get("inc")).toBe("url-rels");
  });

  it("gives null for an artist without an Apple Music link", async () => {
    const { fetch } = fakeFetch(200, linksMosesBoyd.body);

    expect(await createMusicbrainzClient({ fetch }).getAppleMusicArtistId("90c07789-6d90-4b86-9780-0a954cc4469c")).toBeNull();
  });

  it("gives null for an MBID MusicBrainz doesn't know", async () => {
    const { fetch } = fakeFetch(404, { error: "Not Found" });

    expect(await createMusicbrainzClient({ fetch }).getAppleMusicArtistId(JUNGLE)).toBeNull();
  });

  // The MBID goes into the URL path
  it("sends nothing for a value that isn't an MBID", async () => {
    const { fetch, requests } = fakeFetch(200, linksJungle.body);

    expect(await createMusicbrainzClient({ fetch }).getAppleMusicArtistId("../../artist?query=x")).toBeNull();
    expect(requests).toHaveLength(0);
  });
});

describe("errors", () => {
  it("throws MusicbrainzError with the status when MusicBrainz is over its rate limit", async () => {
    const { fetch } = fakeFetch(503, "<html>Service Temporarily Unavailable</html>");
    const client = createMusicbrainzClient({ fetch });

    const err = await client.searchArtists("jungle").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(MusicbrainzError);
    expect(err).toMatchObject({ status: 503 });
  });

  // So the server log says why, not just that it failed
  it("keeps MusicBrainz's own error text in the message", async () => {
    const { fetch } = fakeFetch(400, { error: "Invalid query: unbalanced quotes", help: "For usage, see …" });
    const client = createMusicbrainzClient({ fetch });

    const err = await client.searchArtists("jungle").catch((e: unknown) => e);

    expect(err).toMatchObject({ status: 400, message: "artist search: HTTP 400, Invalid query: unbalanced quotes" });
  });

  it("sends the app's User-Agent and asks for JSON", async () => {
    const { fetch, requests } = fakeFetch(200, jungle.body);
    const client = createMusicbrainzClient({ fetch });

    await client.searchArtists("jungle");

    expect(requests[0]!.headers.get("user-agent")).toBe(USER_AGENT);
    expect(new URL(requests[0]!.url).searchParams.get("fmt")).toBe("json");
  });
});

describe("a dropped connection", () => {
  it("throws MusicbrainzError with the cause, so the route answers 502 and logs it", async () => {
    const client = createMusicbrainzClient({ fetch: async () => Promise.reject(dropped()) });

    const err = await client.searchArtists("jungle").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(MusicbrainzError);
    expect(err).toMatchObject({ status: 0, message: expect.stringContaining("ECONNRESET") });
  });
});

