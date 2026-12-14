import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError } from "h3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrendingSong } from "~~/shared/types/collection";
import TrendingPage from "./trending.vue";

vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

const mbid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const song = (n: number, saves: number): TrendingSong => ({
  itunesId: n,
  artistMbid: mbid(n),
  artist: `Artist ${n}`,
  title: `Song ${n}`,
  previewUrl: `https://audio.example/${n}.m4a`,
  artworkUrl: null,
  saves,
  lastSavedAt: "2026-12-14T10:00:00.000Z",
});

let trending: TrendingSong[] | "fail" = [];
registerEndpoint("/api/trending", () => {
  if (trending === "fail") throw createError({ statusCode: 500 });
  return { songs: trending };
});
registerEndpoint("/api/collection", { method: "GET", handler: () => ({ name: "Saved songs", songs: [], limit: 20 }) });

type Page = Awaited<ReturnType<typeof mountSuspended<typeof TrendingPage>>>;
const mounted: Page[] = [];
beforeEach(() => {
  trending = [song(7, 5), song(8, 2)];
  clearNuxtData();
  useCollectionStore().$patch({ songs: [], loaded: false, loadFailed: false, error: null });
});
afterEach(() => {
  mounted.splice(0).forEach((page) => page.unmount());
  usePreviewPlayer().stop();
});
async function open() {
  const page = await mountSuspended(TrendingPage, { route: "/trending" });
  mounted.push(page);
  return page;
}
const rows = (page: Page) => page.findAll("main li").map((li) => li.text().replace(/\s+/g, " ").trim());

describe("trending page", () => {
  it("lists the songs saved most, most saves first", async () => {
    const page = await open();

    expect(page.get("h1").text()).toBe("Top saves");
    await vi.waitFor(() => expect(rows(page)).toEqual([expect.stringContaining("Song 7"), expect.stringContaining("Song 8")]));
    expect(rows(page)[0]).toContain("5 saves");
  });

  it("plays a song and saves it with the heart", async () => {
    const page = await open();
    await vi.waitFor(() => expect(rows(page)).toHaveLength(2));

    await page.get('button[aria-label="Play preview of Song 7 by Artist 7"]').trigger("click");
    expect(page.get('button[aria-label="Pause preview of Song 7 by Artist 7"]').attributes("aria-pressed")).toBe("true");
    expect(page.get('button[aria-label="Save Song 7 by Artist 7"]').attributes("aria-pressed")).toBe("false");
  });

  it("links back home", async () => {
    const page = await open();
    const crumbs = page.get('nav[aria-label="Breadcrumb"]');
    expect(crumbs.get("a").attributes("href")).toBe("/");
  });

  it("says nothing is trending yet when no song has two saves", async () => {
    trending = [];
    const page = await open();
    await vi.waitFor(() => expect(page.get("main").text()).toContain("Nothing yet"));
  });

  it("says so when the list fails to load", async () => {
    trending = "fail";
    const page = await open();
    await vi.waitFor(() => expect(page.get("main").text()).toContain("Couldn't load"));
  });
});
