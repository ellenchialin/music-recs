import type { Collection, SavedSong } from "~~/shared/types/collection";

export type CollectionError = { artistMbid: string; kind: "full" | "failed" };

// The visitor's saved songs, from /api/collection. The server keeps them (by the visitor cookie);
// this store only mirrors them, so the record crate, the collection page and the links show one count.
//
// Save/Saved answers at once: a click sets what the visitor wants, and the button shows that while the
// write is on its way. Writes go one at a time in click order, so quick clicks can't arrive out of
// order and leave the server on a different state than the button. When a write settles, the server's
// answer becomes the truth again; a failed one falls back to it, which undoes the click
export const useCollectionStore = defineStore("collection", () => {
  const api = useApiFetch();
  const songs = ref<SavedSong[]>([]);
  const limit = ref(20);
  const loaded = ref(false);
  const loadFailed = ref(false);
  const error = ref<CollectionError | null>(null);

  // Clicks the server hasn't confirmed: artist → saved or not. The last click wins
  const wanted = reactive(new Map<string, boolean>());
  // Each artist's newest click, so an older write settling doesn't undo a newer click's display
  const latest = new Map<string, number>();
  let clicks = 0;
  let queue: Promise<void> = Promise.resolve();

  const onServer = (mbid: string) => songs.value.some((s) => s.artistMbid === mbid);
  function isSaved(mbid: string) {
    return wanted.get(mbid) ?? onServer(mbid);
  }
  const count = computed(() => {
    let n = songs.value.length;
    for (const [mbid, want] of wanted) if (want !== onServer(mbid)) n += want ? 1 : -1;
    return n;
  });
  const isFull = computed(() => count.value >= limit.value);

  function apply(collection: Collection) {
    songs.value = collection.songs;
    limit.value = collection.limit;
  }

  // Once per visit; the pages call it on mount (the list depends on the browser's cookie)
  async function load() {
    if (loaded.value) return;
    try {
      apply(await api<Collection>("/api/collection"));
      loaded.value = true;
      loadFailed.value = false;
    } catch {
      loadFailed.value = true;
    }
  }

  // Resolves once this click's write has settled; what happened is in isSaved and error
  function toggle(mbid: string): Promise<void> {
    const want = !isSaved(mbid);
    if (want && isFull.value) {
      error.value = { artistMbid: mbid, kind: "full" };
      return Promise.resolve();
    }
    error.value = null;
    wanted.set(mbid, want);
    const click = ++clicks;
    latest.set(mbid, click);

    const write = async () => {
      try {
        apply(await api<Collection>(`/api/collection/songs/${mbid}`, { method: want ? "PUT" : "DELETE" }));
      } catch (err) {
        if (latest.get(mbid) === click) {
          const status = (err as { statusCode?: number }).statusCode;
          error.value = { artistMbid: mbid, kind: status === 409 ? "full" : "failed" };
        }
      }
      if (latest.get(mbid) === click) {
        wanted.delete(mbid);
        latest.delete(mbid);
      }
    };
    queue = queue.then(write);
    return queue;
  }

  return { songs, limit, loaded, loadFailed, error, count, isFull, isSaved, load, toggle };
});
