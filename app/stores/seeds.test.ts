import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { nextTick } from "vue";
import { MAX_SEEDS, MIN_SEEDS, useSeedsStore } from "./seeds";

const a = (name: string, mbid: string | null = `mbid-${name.trim().toLowerCase()}`) => ({ name, mbid });

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

describe("useSeedsStore", () => {
  it("adds seeds in order, names trimmed", () => {
    const store = useSeedsStore();
    expect(store.add(a(" Tame Impala "))).toBe("added");
    expect(store.add(a("Kokoroko"))).toBe("added");
    expect(store.seeds).toEqual([a("Tame Impala", "mbid-tame impala"), a("Kokoroko")]);
  });

  it("refuses the same artist twice", () => {
    const store = useSeedsStore();
    store.add(a("Tame Impala"));
    expect(store.add(a("tame impala", "mbid-tame impala"))).toBe("duplicate");
    expect(store.seeds).toHaveLength(1);
  });

  // Two artists called Steve Lacy are two seeds
  it("takes same-name artists with different MBIDs", () => {
    const store = useSeedsStore();
    store.add(a("Steve Lacy", "singer"));
    expect(store.add(a("Steve Lacy", "saxophonist"))).toBe("added");
  });

  it("ignores an empty name", () => {
    const store = useSeedsStore();
    expect(store.add(a("   "))).toBe("empty");
    expect(store.seeds).toEqual([]);
  });

  it("holds at most three seeds and is ready from one", () => {
    const store = useSeedsStore();
    expect([MIN_SEEDS, MAX_SEEDS]).toEqual([1, 3]);
    expect(store.isReady).toBe(false);
    store.add(a("A"));
    expect(store.isReady).toBe(true);
    ["B", "C"].forEach((n) => store.add(a(n)));
    expect(store.isFull).toBe(true);
    expect(store.add(a("D"))).toBe("full");
    expect(store.seeds).toHaveLength(3);
  });

  it("removes a seed", () => {
    const store = useSeedsStore();
    ["Tame Impala", "Kokoroko"].forEach((n) => store.add(a(n)));
    store.remove(a("Tame Impala"));
    expect(store.seeds).toEqual([a("Kokoroko")]);
  });

  it("keeps the seeds across page reloads", async () => {
    useSeedsStore().add(a("Tame Impala"));
    // useLocalStorage writes on the next tick
    await nextTick();
    setActivePinia(createPinia());
    expect(useSeedsStore().seeds).toEqual([a("Tame Impala")]);
  });

  // Real bug: the server renders an empty list (no localStorage) and Pinia hydrates it into the browser
  it("keeps the browser's seeds when the server sent an empty state", () => {
    localStorage.setItem("music-recs:seeds", JSON.stringify([a("Tame Impala")]));
    const pinia = createPinia();
    pinia.state.value.seeds = { seeds: [] };
    setActivePinia(pinia);

    expect(useSeedsStore().seeds).toEqual([a("Tame Impala")]);
  });

  // Saved before v3: names only. The recommendations page asks which artist each one meant
  it("keeps names saved before MBIDs, as names still to resolve", async () => {
    localStorage.setItem("music-recs:seeds", JSON.stringify(["Jungle", "Kokoroko"]));
    setActivePinia(createPinia());
    const store = useSeedsStore();
    await nextTick();
    expect(store.seeds).toEqual([a("Jungle", null), a("Kokoroko", null)]);
  });

  // The limit used to be 5; the API rejects more than 3
  it("trims seeds saved under the old limit", async () => {
    localStorage.setItem("music-recs:seeds", JSON.stringify(["A", "B", "C", "D", "E"]));
    setActivePinia(createPinia());
    const store = useSeedsStore();
    await nextTick();
    expect(store.seeds.map((s) => s.name)).toEqual(["A", "B", "C"]);
  });
});
