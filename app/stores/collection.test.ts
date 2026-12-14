import { registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError } from "h3";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SavedSong } from "~~/shared/types/collection";
import { useCollectionStore } from "./collection";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

const song = (artistMbid: string, n = 1): SavedSong => ({
  itunesId: n,
  artistMbid,
  artist: `Artist ${n}`,
  title: `Song ${n}`,
  previewUrl: null,
  artworkUrl: null,
  addedAt: "2026-12-14T10:00:00.000Z",
});
const answer = (songs: SavedSong[]) => ({ name: "Saved songs", songs, limit: 20 });

// A fake server that keeps one collection and records each write as it starts and ends
function fakeServer(initial: SavedSong[] = []) {
  let songs = [...initial];
  const log: string[] = [];
  const holds: (() => void)[] = [];
  let hold = false;
  let fail: number | undefined;
  const unregister: (() => void)[] = [];

  unregister.push(registerEndpoint("/api/collection", { method: "GET", handler: () => answer(songs) }));
  for (const [mbid, n] of [[A, 1], [B, 2]] as const) {
    const url = `/api/collection/songs/${mbid}`;
    const write = (method: "PUT" | "DELETE") => async () => {
      log.push(`${method} ${n} start`);
      if (hold) await new Promise<void>((release) => holds.push(release));
      log.push(`${method} ${n} end`);
      if (fail) throw createError({ statusCode: fail });
      songs = method === "PUT" ? (songs.some((s) => s.artistMbid === mbid) ? songs : [...songs, song(mbid, n)]) : songs.filter((s) => s.artistMbid !== mbid);
      return answer(songs);
    };
    unregister.push(registerEndpoint(url, { method: "PUT", handler: write("PUT") }));
    unregister.push(registerEndpoint(url, { method: "DELETE", handler: write("DELETE") }));
  }
  return {
    log,
    holdWrites: () => (hold = true),
    releaseOne: () => holds.shift()?.(),
    failWith: (status: number) => (fail = status),
    stop: () => unregister.forEach((u) => u()),
  };
}

let server: ReturnType<typeof fakeServer>;

beforeEach(() => setActivePinia(createPinia()));
afterEach(() => server.stop());

describe("useCollectionStore", () => {
  it("loads the visitor's saved songs", async () => {
    server = fakeServer([song(A)]);
    const store = useCollectionStore();

    await store.load();

    expect(store.isSaved(A)).toBe(true);
    expect(store.isSaved(B)).toBe(false);
    expect(store.count).toBe(1);
  });

  it("shows Saved at once, before the server answers", async () => {
    server = fakeServer();
    server.holdWrites();
    const store = useCollectionStore();
    await store.load();

    void store.toggle(A);

    expect(store.isSaved(A)).toBe(true);
    expect(store.count).toBe(1);
    await expect.poll(() => server.log).toEqual(["PUT 1 start"]);
    server.releaseOne();
    await expect.poll(() => store.songs.map((s) => s.title)).toEqual(["Song 1"]);
    expect(store.isSaved(A)).toBe(true);
  });

  it("goes back to unsaved and says so when saving fails", async () => {
    server = fakeServer();
    server.failWith(500);
    const store = useCollectionStore();
    await store.load();

    await store.toggle(A);

    expect(store.isSaved(A)).toBe(false);
    expect(store.count).toBe(0);
    expect(store.error).toEqual({ artistMbid: A, kind: "failed" });
  });

  // Out-of-order answers would leave the button and the server disagreeing; one at a time, in
  // click order, the last click is the state that stays
  it("sends quick clicks one at a time, in order, and ends where the last click left it", async () => {
    server = fakeServer();
    server.holdWrites();
    const store = useCollectionStore();
    await store.load();

    void store.toggle(A);
    void store.toggle(A);
    void store.toggle(A);
    expect(store.isSaved(A)).toBe(true);
    for (let i = 0; i < 3; i++) {
      await expect.poll(() => server.log.filter((l) => l.endsWith("start")).length).toBe(i + 1);
      server.releaseOne();
    }

    await expect.poll(() => server.log).toEqual(["PUT 1 start", "PUT 1 end", "DELETE 1 start", "DELETE 1 end", "PUT 1 start", "PUT 1 end"]);
    await expect.poll(() => store.songs.map((s) => s.artistMbid)).toEqual([A]);
    expect(store.isSaved(A)).toBe(true);
  });

  it("removes a saved song", async () => {
    server = fakeServer([song(A), song(B, 2)]);
    const store = useCollectionStore();
    await store.load();

    await store.toggle(A);

    expect(store.isSaved(A)).toBe(false);
    expect(store.songs.map((s) => s.artistMbid)).toEqual([B]);
  });

  it("refuses a song past the limit without asking the server", async () => {
    server = fakeServer(Array.from({ length: 20 }, (_, i) => song(`00000000-0000-4000-8000-${String(100 + i).padStart(12, "0")}`, 100 + i)));
    const store = useCollectionStore();
    await store.load();

    expect(store.isFull).toBe(true);
    await store.toggle(A);

    expect(store.isSaved(A)).toBe(false);
    expect(server.log).toEqual([]);
    expect(store.error).toEqual({ artistMbid: A, kind: "full" });
  });

  // Another tab may have filled the collection since this one loaded it
  it("says full when the server answers 409", async () => {
    server = fakeServer();
    server.failWith(409);
    const store = useCollectionStore();
    await store.load();

    await store.toggle(A);

    expect(store.isSaved(A)).toBe(false);
    expect(store.error).toEqual({ artistMbid: A, kind: "full" });
  });
});
