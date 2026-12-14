import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedSong } from "~~/shared/types/collection";
import CollectionPage from "./collection.vue";

vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

const mbid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const saved = (n: number, previewUrl: string | null = `https://audio.example/${n}.m4a`): SavedSong => ({
  itunesId: n,
  artistMbid: mbid(n),
  artist: `Artist ${n}`,
  title: `Song ${n}`,
  previewUrl,
  artworkUrl: null,
  addedAt: "2026-12-14T10:00:00.000Z",
});

let songs: SavedSong[] = [];
registerEndpoint("/api/collection", { method: "GET", handler: () => ({ name: "Saved songs", songs, limit: 20 }) });
// DELETE for song 1: answers with the rest
registerEndpoint(`/api/collection/songs/${mbid(1)}`, {
  method: "DELETE",
  handler: () => {
    songs = songs.filter((s) => s.artistMbid !== mbid(1));
    return { name: "Saved songs", songs, limit: 20 };
  },
});

type Page = Awaited<ReturnType<typeof mountSuspended<typeof CollectionPage>>>;
const mounted: Page[] = [];
beforeEach(() => {
  songs = [saved(1), saved(2, null)];
  clearNuxtData();
  useCollectionStore().$patch({ songs: [], loaded: false, loadFailed: false, error: null });
});
afterEach(() => {
  mounted.splice(0).forEach((page) => page.unmount());
  usePreviewPlayer().stop();
});
async function open() {
  const page = await mountSuspended(CollectionPage, { route: "/collection" });
  mounted.push(page);
  await vi.waitFor(() => expect(useCollectionStore().loaded).toBe(true));
  return page;
}
const savedTitles = (page: Page) => page.findAll('[data-testid="saved"] li h2').map((h) => h.text());

describe("collection page", () => {
  it("lists the saved songs in the order they were saved, with how many fit", async () => {
    const page = await open();

    expect(page.get("h1").text()).toBe("Saved songs");
    expect(savedTitles(page)).toEqual(["Song 1", "Song 2"]);
    expect(page.get('[data-testid="saved"]').text()).toContain("2 of 20");
  });

  it("plays a saved song's preview, and says when a song has none", async () => {
    const page = await open();
    const play = page.get('button[aria-label="Play preview of Song 1 by Artist 1"]');

    await play.trigger("click");

    expect(play.attributes("aria-pressed")).toBe("true");
    expect(page.findAll('[data-testid="saved"] li')[1]!.text()).toContain("No preview");
  });

  it("takes a removed song off the list", async () => {
    const page = await open();

    await page.get('button[aria-label="Remove Song 1 by Artist 1"]').trigger("click");

    await vi.waitFor(() => expect(savedTitles(page)).toEqual(["Song 2"]));
    expect(page.get('[data-testid="saved"]').text()).toContain("1 of 20");
  });

  // Review A1: the focused Remove button goes with its row, and focus fell to <body>
  describe("after Remove", () => {
    async function openAttached() {
      const page = await mountSuspended(CollectionPage, { route: "/collection", attachTo: document.body });
      mounted.push(page);
      await vi.waitFor(() => expect(useCollectionStore().loaded).toBe(true));
      return page;
    }
    const focusedLabel = () => (document.activeElement as HTMLElement | null)?.getAttribute("aria-label") ?? document.activeElement?.tagName;

    it("moves focus to the next song's Remove and says what was removed", async () => {
      const page = await openAttached();
      const remove = page.get('button[aria-label="Remove Song 1 by Artist 1"]');
      (remove.element as HTMLElement).focus();

      await remove.trigger("click");

      await vi.waitFor(() => expect(focusedLabel()).toBe("Remove Song 2 by Artist 2"));
      expect(page.get('[data-testid="saved-status"]').text()).toBe("Removed Song 1 by Artist 1. 1 saved.");
    });

    it("moves focus to the heading when the last song goes", async () => {
      songs = [saved(1)];
      const page = await openAttached();
      const remove = page.get('button[aria-label="Remove Song 1 by Artist 1"]');
      (remove.element as HTMLElement).focus();

      await remove.trigger("click");

      await vi.waitFor(() => expect(document.activeElement?.tagName).toBe("H1"));
      expect(page.get('[data-testid="saved-status"]').text()).toBe("Removed Song 1 by Artist 1. 0 saved.");
    });
  });

  it("points to the recommendations when nothing is saved yet", async () => {
    songs = [];
    const page = await open();

    expect(page.get('[data-testid="saved"]').text()).toContain("Nothing saved yet");
    expect(page.get('[data-testid="saved"] a').attributes("href")).toBe("/");
  });

  // Trending has its own page, linked from home
  it("lists only the visitor's own songs", async () => {
    const page = await open();
    expect(page.find('[data-testid="trending"]').exists()).toBe(false);
  });
});
