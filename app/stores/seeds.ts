import { skipHydrate } from "pinia";
import type { ArtistRef } from "~~/shared/types/artist";
import { normalizeArtistName } from "~~/shared/utils/normalize-artist-name";

export const MIN_SEEDS = 1;
export const MAX_SEEDS = 3;

export type AddResult = "added" | "duplicate" | "full" | "empty";

// The same artist: same MBID, or the same name when neither has one
const sameArtist = (x: ArtistRef, y: ArtistRef) =>
  x.mbid || y.mbid ? x.mbid === y.mbid : normalizeArtistName(x.name) === normalizeArtistName(y.name);

// Saved before v3 as plain names; kept as names still to resolve
function upgrade(saved: unknown): ArtistRef[] {
  if (!Array.isArray(saved)) return [];
  return saved.flatMap((s): ArtistRef[] => {
    if (typeof s === "string") return [{ name: s, mbid: null }];
    if (s && typeof s === "object" && typeof s.name === "string") return [{ name: s.name, mbid: typeof s.mbid === "string" ? s.mbid : null }];
    return [];
  });
}

// The user's seed artists, kept in localStorage. Names and MusicBrainz IDs only, nothing about the user
export const useSeedsStore = defineStore("seeds", () => {
  // initOnMounted: read only after mount, or server and client HTML differ (hydration mismatch)
  const seeds = useLocalStorage<ArtistRef[]>("music-recs:seeds", [], { initOnMounted: true });

  // Old formats (names only, or more than 3 from when the limit was 5) become today's
  watch(
    seeds,
    (list) => {
      const upgraded = upgrade(list).slice(0, MAX_SEEDS);
      if (JSON.stringify(upgraded) !== JSON.stringify(list)) seeds.value = upgraded;
    },
    { immediate: true },
  );

  const isReady = computed(() => seeds.value.length >= MIN_SEEDS);
  const isFull = computed(() => seeds.value.length >= MAX_SEEDS);

  // Returns a result; the component decides what to tell the user
  function add(artist: ArtistRef): AddResult {
    const seed = { name: artist.name.trim(), mbid: artist.mbid };
    if (!seed.name) return "empty";
    if (seeds.value.some((s) => sameArtist(s, seed))) return "duplicate";
    if (isFull.value) return "full";
    seeds.value = [...seeds.value, seed];
    return "added";
  }

  function remove(artist: ArtistRef) {
    seeds.value = seeds.value.filter((s) => !sameArtist(s, artist));
  }

  // skipHydrate: otherwise the server's empty state overwrites the seeds from localStorage
  return { seeds: skipHydrate(seeds), isReady, isFull, add, remove };
});
