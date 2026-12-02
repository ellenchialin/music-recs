import { describe, expect, it } from "vitest";
import badRequest from "./fixtures/search-bad-request.json";
import artistsJungle from "./fixtures/artists-jungle.json";
import lookupSongs from "./fixtures/lookup-songs.json";
import utada from "./fixtures/search-utada-first-love.json";
import { ItunesError, createItunesClient } from "./client";

function fakeFetch(status: number, body: unknown) {
  const calls: URL[] = [];
  const fetch = async (input: string | URL | Request) => {
    calls.push(new URL(String(input)));
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(text, { status });
  };
  return { fetch, calls };
}

describe("createItunesClient", () => {
  it("searches songs in the Taiwan store by default", async () => {
    const { fetch, calls } = fakeFetch(200, utada.body);
    const client = createItunesClient({ fetch });

    const tracks = await client.searchTracks("宇多田ヒカル First Love", { limit: 5 });

    expect(tracks[0]?.name).toBe("First Love");
    expect(calls[0]?.pathname).toBe("/search");
    expect(Object.fromEntries(calls[0]?.searchParams ?? [])).toEqual({
      term: "宇多田ヒカル First Love",
      entity: "song",
      limit: "5",
      country: "TW",
    });
  });

  it("can search another country's store", async () => {
    const { fetch, calls } = fakeFetch(200, utada.body);
    const client = createItunesClient({ fetch, country: "JP" });

    await client.searchTracks("First Love");

    expect(calls[0]?.searchParams.get("country")).toBe("JP");
  });

  it("can override the store for a single search", async () => {
    const { fetch, calls } = fakeFetch(200, utada.body);
    const client = createItunesClient({ fetch });

    await client.searchTracks("First Love", { country: "US" });
    await client.searchTracks("First Love");

    expect(calls.map((c) => c.searchParams.get("country"))).toEqual(["US", "TW"]);
  });

  it("throws ItunesError with the API's message for a 400", async () => {
    const { fetch } = fakeFetch(badRequest.status, badRequest.body);
    const client = createItunesClient({ fetch });

    const err = await client.searchTracks("x").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ItunesError);
    expect(err).toMatchObject({ status: 400 });
    expect((err as Error).message).toContain("Invalid value(s)");
  });

  // When rate-limited, iTunes may answer 403/429 with an HTML page
  it("throws ItunesError when the server returns something that is not JSON", async () => {
    const { fetch } = fakeFetch(403, "<html>Forbidden</html>");
    const client = createItunesClient({ fetch });

    const err = await client.searchTracks("x").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ItunesError);
    expect(err).toMatchObject({ status: 403 });
  });
});

describe("searchArtists", () => {
  it("searches artists, not songs, with each one's iTunes ID and genre", async () => {
    const { fetch, calls } = fakeFetch(200, artistsJungle.body);

    const artists = await createItunesClient({ fetch }).searchArtists("Jungle", { country: "US" });

    expect(artists[0]).toEqual({ id: 825833522, name: "Jungle", genre: "Electronic" });
    expect(artists.filter((a) => a.name === "Jungle").length).toBeGreaterThan(5);
    expect(Object.fromEntries(calls[0]?.searchParams ?? [])).toMatchObject({ term: "Jungle", entity: "musicArtist", country: "US" });
  });

  it("gives null for an artist without a genre", async () => {
    const { fetch } = fakeFetch(200, artistsJungle.body);

    const artists = await createItunesClient({ fetch }).searchArtists("Jungle");

    expect(artists.find((a) => a.id === 1712951703)?.genre).toBeNull();
  });
});

describe("lookupSongs", () => {
  // One request for a whole list: iTunes applies the limit to each artist
  it("lists several artists' songs in one request, most popular first, each with its own artist ID", async () => {
    const { fetch, calls } = fakeFetch(200, lookupSongs.body);

    const songs = await createItunesClient({ fetch }).lookupSongs([825833522, 53698], { limit: 10 });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.pathname).toBe("/lookup");
    expect(Object.fromEntries(calls[0]?.searchParams ?? [])).toMatchObject({ id: "825833522,53698", entity: "song", limit: "10", country: "TW" });
    expect(songs.filter((s) => s.artistId === 825833522)).toHaveLength(10);
    expect(songs.filter((s) => s.artistId === 53698).length).toBeGreaterThan(0);
    // The artist entry that heads the answer isn't a song
    expect(songs[0]).toMatchObject({ name: "Casio", artist: "Jungle", artistId: 825833522 });
    expect(songs.every((s) => s.previewUrl === null || s.previewUrl.startsWith("https://"))).toBe(true);
  });

  it("keeps songs by others that feature the artist, marked with their own artist ID", async () => {
    const { fetch } = fakeFetch(200, lookupSongs.body);

    const songs = await createItunesClient({ fetch }).lookupSongs([53698]);

    expect(songs.some((s) => s.artistId !== 53698 && s.name.includes("Steve Lacy"))).toBe(true);
  });
});
