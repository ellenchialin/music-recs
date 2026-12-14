import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError } from "h3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSeedsStore } from "~/stores/seeds";
import SeedInput from "./SeedInput.vue";

const artist = (name: string, mbid: string, listeners: number | null, disambiguation: string | null = null) => ({
  name,
  mbid,
  disambiguation,
  listeners,
});
const TAME = artist("Tame Impala", "mbid-tame", 3_000_000);
const JENNIE = artist("Tame Impala, JENNIE", "mbid-jennie", 50_000);
const POND = artist("Pond", "mbid-pond", null);
const STEVE_SINGER = artist("Steve Lacy", "mbid-steve-singer", 900_000, "US singer, guitarist");
const STEVE_SAX = artist("Steve Lacy", "mbid-steve-sax", 20_000, "US jazz saxophonist");
const ref = (a: { name: string; mbid: string }) => ({ name: a.name, mbid: a.mbid });

const searched: string[] = [];
// Fake search API: the same two artists for any query, 429 for queries starting with "busy",
// nothing for "zzq…". Waits for `gate` when one is set, like a slow MusicBrainz
let gate: Promise<void> | null = null;
// Every search fails, like a MusicBrainz that timed out
let searchFails = false;
registerEndpoint("/api/artists/search", async (event) => {
  const q = new URLSearchParams(event.path.split("?")[1]).get("q") ?? "";
  searched.push(q);
  if (gate) await gate;
  if (searchFails) throw createError({ statusCode: 502, statusMessage: "Music data is unavailable, try again later" });
  if (q.startsWith("busy")) throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  if (q.startsWith("broken")) throw createError({ statusCode: 500, statusMessage: "Server Error" });
  if (q.startsWith("zzq")) return [];
  if (q.startsWith("steve")) return [STEVE_SINGER, STEVE_SAX];
  return [TAME, JENNIE];
});

// Fake instant search over names we already know: only "tame…" and "pon…" match.
// knownFailures[q] requests for q fail first
const known: string[] = [];
let knownFailures: Record<string, number> = {};
registerEndpoint("/api/artists/known", (event) => {
  const q = new URLSearchParams(event.path.split("?")[1]).get("q") ?? "";
  known.push(q);
  if ((knownFailures[q] ?? 0) > 0) {
    knownFailures[q]!--;
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  }
  if (q.startsWith("tame")) return [TAME];
  if (q.startsWith("pon")) return [POND];
  return [];
});

// The Nuxt app's Pinia is shared between tests
beforeEach(() => {
  localStorage.clear();
  useSeedsStore().seeds = [];
  searched.length = 0;
  known.length = 0;
  knownFailures = {};
  gate = null;
  searchFails = false;
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function mountInput() {
  const wrapper = await mountSuspended(SeedInput);
  return { wrapper, input: wrapper.get("input"), store: useSeedsStore() };
}

// Waits for MusicBrainz's answer too, not just the instant matches shown before it
async function typeAndWaitForOptions(wrapper: Awaited<ReturnType<typeof mountInput>>["wrapper"], text: string) {
  await wrapper.get("input").setValue(text);
  await vi.waitFor(
    () => {
      expect(wrapper.findAll('[role="option"]').length).toBeGreaterThan(0);
      expect(wrapper.get("#seed-input-hint").text()).not.toBe("Searching…");
    },
    { timeout: 2000 },
  );
}

describe("SeedInput", () => {
  // Names are ambiguous, so a seed is always an artist MusicBrainz knows
  it("adds the top suggestion on Enter and clears the box", async () => {
    const { wrapper, input, store } = await mountInput();
    await typeAndWaitForOptions(wrapper, "tame");
    await input.trigger("keydown", { key: "Enter" });
    expect(store.seeds).toEqual([ref(TAME)]);
    expect((input.element as HTMLInputElement).value).toBe("");
  });

  it("waits for the search when Enter comes first, then adds the top match", async () => {
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    const { input, store } = await mountInput();
    await input.setValue("kokoroko");
    await input.trigger("keydown", { key: "Enter" });
    expect(store.seeds).toEqual([]);
    release();
    await vi.waitFor(() => expect(store.seeds).toEqual([ref(TAME)]), { timeout: 2000 });
  });

  // Smoke test, 2026-12-14: the search hung, and Enter waited on it with "Tame Impala" already listed
  it("adds the match it already has when Enter waits on a search that then fails", async () => {
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    searchFails = true;
    const { wrapper, input, store } = await mountInput();
    await input.setValue("tame impala");
    await vi.waitFor(() => expect(wrapper.findAll('[role="option"]').map((o) => o.text())).toEqual([expect.stringContaining("Tame Impala")]), { timeout: 2000 });

    await input.trigger("keydown", { key: "Enter" });
    expect(store.seeds).toEqual([]);
    release();

    await vi.waitFor(() => expect(store.seeds).toEqual([ref(TAME)]), { timeout: 2000 });
  });

  it("shows the disambiguation that tells same-name artists apart", async () => {
    const { wrapper, store } = await mountInput();
    await typeAndWaitForOptions(wrapper, "steve lacy");
    expect(wrapper.findAll('[role="option"]').map((o) => o.text())).toEqual([
      expect.stringContaining("US singer, guitarist"),
      expect.stringContaining("US jazz saxophonist"),
    ]);
    await wrapper.findAll('[role="option"]')[1]!.trigger("mousedown");
    expect(store.seeds).toEqual([ref(STEVE_SAX)]);
  });

  it("shows suggestions and adds the one clicked", async () => {
    const { wrapper, store } = await mountInput();
    await typeAndWaitForOptions(wrapper, "tame");
    expect(wrapper.findAll('[role="option"]').map((o) => o.text())).toEqual([
      expect.stringContaining("Tame Impala"),
      expect.stringContaining("Tame Impala, JENNIE"),
    ]);
    await wrapper.findAll('[role="option"]')[0]!.trigger("mousedown");
    expect(store.seeds).toEqual([ref(TAME)]);
  });

  it("adds the highlighted suggestion with the arrow keys and Enter", async () => {
    const { wrapper, input, store } = await mountInput();
    await typeAndWaitForOptions(wrapper, "tame");
    await input.trigger("keydown", { key: "ArrowDown" });
    await input.trigger("keydown", { key: "ArrowDown" });
    expect(wrapper.findAll('[role="option"]')[1]!.attributes("aria-selected")).toBe("true");
    await input.trigger("keydown", { key: "Enter" });
    expect(store.seeds).toEqual([ref(JENNIE)]);
  });

  // Typical typing leaves 150–300ms between keys
  it("searches once for words typed at a normal pace", async () => {
    const { wrapper, input } = await mountInput();
    for (const text of ["d", "da", "dan", "dani", "danie", "daniel", "daniel c", "daniel ca"]) {
      await input.setValue(text);
      await wait(250);
    }
    await vi.waitFor(() => expect(wrapper.get("#seed-input-hint").text()).not.toBe("Searching…"), { timeout: 2000 });
    expect(searched).toEqual(["daniel ca"]);
  });

  it("does not search the same words twice", async () => {
    const { wrapper, input } = await mountInput();
    await typeAndWaitForOptions(wrapper, "daniel");
    await input.setValue("dan");
    await wait(600);
    await input.setValue("daniel");
    await wait(600);
    expect(searched).toEqual(["daniel", "dan"]);
    expect(wrapper.findAll('[role="option"]').length).toBeGreaterThan(0);
  });

  it("says so when the artist is already a seed", async () => {
    const { wrapper, input, store } = await mountInput();
    store.add(ref(TAME));
    await typeAndWaitForOptions(wrapper, "tame impala");
    await input.trigger("keydown", { key: "Enter" });
    expect(wrapper.text()).toContain("Already added");
    expect(store.seeds).toEqual([ref(TAME)]);
  });

  // Real bug: with the dev database missing its tables, every search answered 500 and the input
  // told the visitor to check their spelling
  it("says the search failed, not that the spelling is wrong, when the server errors", async () => {
    const { wrapper, input, store } = await mountInput();
    await input.setValue("broken search");
    await vi.waitFor(() => expect(wrapper.text()).toContain("Artist search isn't working right now. Try again in a moment."), {
      timeout: 2000,
    });
    expect(wrapper.text()).not.toContain("No artist found");
    await input.trigger("keydown", { key: "Enter" });
    expect(store.seeds).toEqual([]);
  });

  it("says so when there are too many searches, and adds nothing", async () => {
    const { wrapper, input, store } = await mountInput();
    await input.setValue("busy signal");
    await vi.waitFor(() => expect(wrapper.text()).toContain("Too many searches"), { timeout: 2000 });
    expect(searched.filter((q) => q === "busy signal")).toHaveLength(1);
    await input.trigger("keydown", { key: "Enter" });
    expect(store.seeds).toEqual([]);
  });

  // MusicBrainz's search takes a second or more; without feedback the box looks broken
  it("shows that it's searching from the first keystroke until results arrive", async () => {
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    const { wrapper, input } = await mountInput();
    await input.setValue("tame");
    expect(wrapper.get("#seed-input-hint").text()).toBe("Searching…");
    release();
    await vi.waitFor(() => expect(wrapper.get("#seed-input-hint").text()).not.toBe("Searching…"), { timeout: 2000 });
  });

  it("doesn't search or show searching for a single letter", async () => {
    const { wrapper, input } = await mountInput();
    await input.setValue("t");
    expect(wrapper.get("#seed-input-hint").text()).not.toBe("Searching…");
    await wait(500);
    expect([...known, ...searched]).toEqual([]);
  });

  it("says when nothing matches, and Enter adds nothing", async () => {
    const { wrapper, input, store } = await mountInput();
    await input.setValue("zzqx band");
    await vi.waitFor(() => expect(wrapper.get("#seed-input-hint").text()).toBe("No artist found. Check the spelling."), {
      timeout: 2000,
    });
    await input.trigger("keydown", { key: "Enter" });
    expect(store.seeds).toEqual([]);
  });

  // Our own names answer in milliseconds; MusicBrainz takes seconds
  it("shows names we already know while MusicBrainz is still searching", async () => {
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    const { wrapper, input } = await mountInput();
    await input.setValue("tame");
    const options = () => wrapper.findAll('[role="option"]').map((o) => o.text());
    await vi.waitFor(() => expect(options()).toEqual([expect.stringContaining("Tame Impala")]), { timeout: 2000 });
    expect(wrapper.get("#seed-input-hint").text()).toBe("Searching…");

    release();
    // MusicBrainz's extra match is added below, without moving what's already there
    await vi.waitFor(() => expect(options()).toHaveLength(2), { timeout: 2000 });
    expect(options()[0]).toContain("Tame Impala");
    expect(options()[1]).toContain("Tame Impala, JENNIE");
  });

  it("leaves out the listener count when we don't know it", async () => {
    const { wrapper, input } = await mountInput();
    await input.setValue("pon");
    await vi.waitFor(() => expect(wrapper.findAll('[role="option"]').map((o) => o.text())).toContain("Pond"), { timeout: 2000 });
  });

  describe("while MusicBrainz is slow", () => {
    let release: () => void;
    beforeEach(() => {
      gate = new Promise((r) => (release = r));
    });
    const options = (wrapper: Awaited<ReturnType<typeof mountInput>>["wrapper"]) =>
      wrapper.findAll('[role="option"]').map((o) => o.text());

    // Tapping elsewhere on a phone shouldn't bring the list back seconds later
    it("keeps the list closed after leaving the box, even when answers arrive later", async () => {
      const { wrapper, input } = await mountInput();
      await input.setValue("tame");
      await vi.waitFor(() => expect(options(wrapper)).toHaveLength(1), { timeout: 2000 });
      await input.trigger("blur");
      release();
      await wait(600);
      expect(options(wrapper)).toEqual([]);
    });

    it("keeps the list closed after Escape, even when answers arrive later", async () => {
      const { wrapper, input } = await mountInput();
      await input.setValue("tame");
      await input.trigger("keydown", { key: "Escape" });
      release();
      await wait(600);
      expect(options(wrapper)).toEqual([]);
    });

    it("keeps the highlighted name when MusicBrainz's answer arrives", async () => {
      const { wrapper, input, store } = await mountInput();
      await input.setValue("tame");
      await vi.waitFor(() => expect(options(wrapper)).toHaveLength(1), { timeout: 2000 });
      await input.trigger("keydown", { key: "ArrowDown" });
      release();
      await vi.waitFor(() => expect(options(wrapper)).toHaveLength(2), { timeout: 2000 });
      expect(wrapper.findAll('[role="option"]')[0]!.attributes("aria-selected")).toBe("true");
      await input.trigger("keydown", { key: "Enter" });
      expect(store.seeds).toEqual([ref(TAME)]);
    });

    // Narrowing the search keeps what still matches instead of collapsing the list
    it("keeps names that still match while the next search runs", async () => {
      release();
      const { wrapper, input } = await mountInput();
      await typeAndWaitForOptions(wrapper, "tame");
      gate = new Promise((r) => (release = r));
      await input.setValue("tame impala, j");
      expect(options(wrapper)).toEqual([expect.stringContaining("Tame Impala, JENNIE")]);
      await wait(250);
      expect(options(wrapper)).toEqual([expect.stringContaining("Tame Impala, JENNIE")]);
      release();
    });
  });

  // A failed instant search isn't remembered as "nothing": the MusicBrainz step asks again
  it("still finds names we know when the first instant search fails", async () => {
    knownFailures = { pon: 1 };
    const { wrapper } = await mountInput();
    await typeAndWaitForOptions(wrapper, "pon");
    expect(wrapper.findAll('[role="option"]').map((o) => o.text())).toContain("Pond");
  });
});

