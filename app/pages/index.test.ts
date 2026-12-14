import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { flushPromises } from "@vue/test-utils";
import App from "../app.vue";
import IndexPage from "./index.vue";

// Readable fake MBIDs: id(1) = 00000000-0000-4000-8000-000000000001
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TAME = { name: "Tame Impala", mbid: id(1) };
const KOKOROKO = { name: "Kokoroko", mbid: id(2) };

beforeEach(() => {
  localStorage.clear();
  useSeedsStore().seeds = [];
});

type Page = Awaited<ReturnType<typeof mountSuspended<typeof IndexPage>>>;
const recommendButton = (wrapper: Page) => wrapper.findAll("button").find((b) => b.text().includes("Recommend"))!;

// Tests share one router, so unmount pages after each test
const mounted: Page[] = [];
const open = async (route = "/") => {
  const page = await mountSuspended(IndexPage, { route });
  mounted.push(page);
  return page;
};
const mountedApps: { unmount: () => void }[] = [];
afterEach(() => {
  mounted.splice(0).forEach((page) => page.unmount());
  mountedApps.splice(0).forEach((app) => app.unmount());
});

describe("index page", () => {
  // The title comes from app.vue's site-wide default, so mount the whole app.
  // Without it the tab and bookmarks showed only the URL
  it("has a page title", async () => {
    // Unmounted with the pages after each test, even when an assertion fails
    mountedApps.push(await mountSuspended(App, { route: "/" }));
    await vi.waitFor(() => expect(document.title).toBe("Music Recs"));
  });

  // What search results and link previews say about the site: both ways in
  it("describes the site as artists or a vibe", async () => {
    mountedApps.push(await mountSuspended(App, { route: "/" }));
    const description = () => document.querySelector('meta[name="description"]')?.getAttribute("content");
    await vi.waitFor(() =>
      expect(description()).toBe(
        "Name a few artists or describe a vibe, and get ten records you can preview, with a way to dig deeper from any of them.",
      ),
    );
    expect(document.querySelector('meta[property="og:description"]')?.getAttribute("content")).toBe(description());
  });


  // The words are separate elements with no space between them, so aria-label gives the name
  it("shows the app title", async () => {
    const page = await open();
    const title = page.get("h1");
    expect(title.attributes("aria-label")).toBe("Music Recs");
    expect(title.findAll("span").map((s) => s.text())).toEqual(["Music", "Recs"]);
  });

  // Recommend is the one action here; the results are linked from the Taste Check instead
  it("doesn't link away from picking artists", async () => {
    const page = await open();
    expect(page.findAll("a").some((a) => a.attributes("href") === "/stats")).toBe(false);
  });

  describe("top saves link", () => {
    let trending: { title: string }[] = [];
    registerEndpoint("/api/trending", () => ({ songs: trending }));
    const link = (page: Page) => page.findAll("a").find((a) => a.attributes("href") === "/trending");

    // An empty list is a dead end, so the way in only shows once there is something to see
    it("isn't there while no song is trending", async () => {
      trending = [];
      clearNuxtData();
      const page = await open();
      await flushPromises();
      expect(link(page)).toBeUndefined();
    });

    it("sits at the far end of the mode switch's row once songs are trending", async () => {
      trending = [{ title: "Song 1" }];
      clearNuxtData();
      const page = await open();
      await vi.waitFor(() => expect(link(page)?.text()).toBe("Top saves →"));
      const row = link(page)!.element.parentElement!;
      expect(row.querySelector('[role="radiogroup"], fieldset')).not.toBeNull();
      expect(row.className).toContain("justify-between");
    });
  });

  describe("saved songs link", () => {
    const savedSong = (n: number) => ({
      itunesId: n,
      artistMbid: id(100 + n),
      artist: `Artist ${n}`,
      title: `Song ${n}`,
      previewUrl: null,
      artworkUrl: null,
      addedAt: "2026-12-14T10:00:00.000Z",
    });
    afterEach(() => useCollectionStore().$patch({ songs: [], loaded: false }));

    // A first visit has one thing to do: pick artists
    it("isn't there before anything is saved", async () => {
      useCollectionStore().$patch({ songs: [], loaded: true });
      const page = await open();
      expect(page.findAll("a").some((a) => a.attributes("href") === "/collection")).toBe(false);
    });

    it("leads to the saved songs once there are some", async () => {
      useCollectionStore().$patch({ songs: [savedSong(1), savedSong(2)], loaded: true });
      const page = await open();
      const link = page.findAll("a").find((a) => a.attributes("href") === "/collection")!;
      expect(link.find(".short\\:hidden").text()).toBe("Your saved songs");
      expect(link.text()).toContain("(2) →");
    });
  });

  it("shows no placeholder text before any artist is added", async () => {
    const page = await open();
    expect(page.text()).not.toContain("Your artists will appear here");
  });

  it("lists added artists as tags under the record", async () => {
    const page = await open();
    const record = () => page.find('[data-testid="vinyl-record"]');
    const tags = () => page.findAll('ul[aria-label="Your artists"] li').map((li) => li.text().replace("×", "").trim());

    expect(record().exists()).toBe(true);
    expect(tags()).toEqual([]);

    useSeedsStore().add(TAME);
    useSeedsStore().add(KOKOROKO);
    await nextTick();

    expect(record().exists()).toBe(true);
    expect(tags()).toEqual(["Tame Impala", "Kokoroko"]);
  });

  // The disabled button is the only cue: a line beside it repeated it and crowded the row
  it("keeps Recommend disabled until there is a seed, with no hint beside it", async () => {
    const page = await open();
    expect(recommendButton(page).attributes("disabled")).toBeDefined();
    expect(page.text()).not.toContain("Add an artist first");
    useSeedsStore().add(TAME);
    await nextTick();
    expect(recommendButton(page).attributes("disabled")).toBeUndefined();
  });

  it("removes a seed from the list", async () => {
    const store = useSeedsStore();
    [TAME, KOKOROKO].forEach((a) => store.add(a));
    const page = await open();
    await page.get('button[aria-label="Remove Tame Impala"]').trigger("click");
    expect(store.seeds).toEqual([KOKOROKO]);
  });

  it("goes to the recommendations page with the seeds and their MBIDs", async () => {
    [TAME, KOKOROKO].forEach((a) => useSeedsStore().add(a));
    const page = await open();
    await recommendButton(page).trigger("click");
    await vi.waitFor(() =>
      expect(useRouter().currentRoute.value).toMatchObject({
        path: "/recommendations",
        query: { seed: ["Tame Impala", "Kokoroko"], mbid: [id(1), id(2)] },
      }),
    );
    expect(useState("needle-drop").value).toBe(true);
  });

  it("takes the seeds from the URL when coming back from recommendations", async () => {
    useSeedsStore().add({ name: "Radiohead", mbid: id(9) });
    await open(`/?seed=Tame+Impala&seed=Kokoroko&mbid=${id(1)}&mbid=${id(2)}`);
    await vi.waitFor(() => expect(useSeedsStore().seeds).toEqual([TAME, KOKOROKO]));
    await vi.waitFor(() => expect(useRouter().currentRoute.value.fullPath).toBe("/"));
  });

  describe("two ways to start", () => {
    const mode = (page: Page, value: string) => page.get(`input[name="start-mode"][value="${value}"]`);
    const checkedMode = (page: Page) =>
      page.findAll('input[name="start-mode"]').find((i) => (i.element as HTMLInputElement).checked)?.attributes("value");
    const button = (page: Page, text: string) => page.findAll("button").find((b) => b.text().includes(text));
    const panel = (page: Page, name: string) => page.get(`[data-testid="start-${name}"]`);

    it("says there are two ways, and starts with picking artists", async () => {
      const page = await open();

      expect(page.text()).toContain("Name a few artists, or just describe what you're in the mood for.");
      expect(page.get("fieldset legend").text()).toBe("Start from");
      expect(page.get("fieldset").findAll("label").map((l) => l.text())).toEqual(["By artist", "By vibe"]);
      expect(checkedMode(page)).toBe("artists");
      expect(panel(page, "artists").attributes("inert")).toBeUndefined();
      expect(panel(page, "vibe").attributes("inert")).toBeDefined();
    });

    it("swaps the artist search for a description box", async () => {
      const page = await open();

      await mode(page, "vibe").setValue(true);

      const box = page.get("textarea");
      expect(box.attributes("maxlength")).toBe("200");
      expect(box.attributes("placeholder")).toMatch(/^e\.g\. /);
      // Both stay in the layout, so switching doesn't move anything; only one can be used
      expect(panel(page, "vibe").attributes("inert")).toBeUndefined();
      expect(panel(page, "artists").attributes("inert")).toBeDefined();
      expect(button(page, "Find artists")!.attributes("disabled")).toBeDefined();
      expect(button(page, "Recommend")).toBeUndefined();
    });

    it("hands the description to the describe page, which starts at once", async () => {
      const page = await open();
      await mode(page, "vibe").setValue(true);

      await page.get("textarea").setValue("  Like Tame Impala, but for running ");
      await button(page, "Find artists")!.trigger("click");

      await vi.waitFor(() =>
        expect(useRouter().currentRoute.value).toMatchObject({ path: "/describe", query: { q: "Like Tame Impala, but for running" } }),
      );
      expect(useState("describe-now").value).toBe(true);
    });
  });
});
