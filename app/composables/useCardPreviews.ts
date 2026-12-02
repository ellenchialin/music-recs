import type { CardPreview, RecommendationCard } from "~~/shared/types/recommendations";
import { cardId, previewQueue } from "~/utils/card-previews";
import { readSse } from "~/utils/sse";

// The recommendations list arrives before previews that weren't cached. This asks /api/previews
// for the missing ones near the record on screen (previewQueue) in one streamed request, nearest
// first, and again for the next ones as the visitor moves on. Each is kept as it arrives, by MBID
// (cardId), so going back to a level doesn't fetch it again. Merge them into cards with
// withPreviews().
// One request, not several at once: right after a deploy, Vercel starts a new instance (about 2 s)
// for requests that arrive together, and the record on screen was often the one that waited

const ERROR: CardPreview = { track: null, preview: { status: "error" } };

export function useCardPreviews() {
  const loaded = useState<Record<string, CardPreview>>("card-previews", () => ({}));
  const api = useApiFetch();
  const inFlight = new Set<string>();
  // Stops the stream when the page goes away
  const leaving = new AbortController();
  onScopeDispose(() => leaving.abort());

  // onFirst runs once: when the first preview arrives, or when there's nothing to wait for
  // ids: cardIds, which are MBIDs for every v3 card
  async function fetchPreviews(ids: string[], onFirst?: () => void) {
    let first = onFirst;
    const settle = () => {
      first?.();
      first = undefined;
    };
    const wanted = ids.filter((id) => !loaded.value[id] && !inFlight.has(id));
    if (wanted.length === 0) return settle();
    for (const id of wanted) inFlight.add(id);
    try {
      const body = await api<ReadableStream<Uint8Array>>("/api/previews", {
        query: { artist: wanted },
        responseType: "stream",
        signal: leaving.signal,
      });
      await readSse(body, ({ event, data }) => {
        if (event !== "preview") return;
        const { mbid, ...preview } = JSON.parse(data) as { mbid: string } & CardPreview;
        loaded.value[mbid] = preview;
        // Done with this one now, so a Retry on it works while the rest are still coming
        inFlight.delete(mbid);
        settle();
      });
    } catch {
      // Includes 429 and a dropped connection; handled below
    } finally {
      // Anything the stream didn't deliver becomes an error, so its card offers Retry
      for (const id of wanted) {
        if (!inFlight.has(id)) continue;
        inFlight.delete(id);
        if (!leaving.signal.aborted) loaded.value[id] ??= ERROR;
      }
      settle();
    }
  }

  // onFirst: see fetchPreviews. The page waits for it before asking for reasons, so the record on
  // screen gets its preview without another request arriving alongside
  function load(cards: RecommendationCard[], active: number, onFirst?: () => void) {
    return fetchPreviews(previewQueue(cards, active), onFirst);
  }

  // The tapped card first, then every other card of the page that failed, in one request
  function retry(card: RecommendationCard, cards: RecommendationCard[] = []) {
    const tapped = cardId(card);
    const failed = cards.map(cardId).filter((id) => id !== tapped && loaded.value[id]?.preview.status === "error");
    const again = [tapped, ...failed];
    const keys = new Set(again);
    loaded.value = Object.fromEntries(Object.entries(loaded.value).filter(([key]) => !keys.has(key)));
    void fetchPreviews(again);
  }

  return { loaded, load, retry };
}
