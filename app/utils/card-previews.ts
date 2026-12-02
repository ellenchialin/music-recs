import type { CardPreview, RecommendationCard } from "~~/shared/types/recommendations";
import { normalizeArtistName } from "~~/shared/utils/normalize-artist-name";

// The list arrives before most previews; these decide which to fetch first and merge them back in

// What identifies a record on the page: its MBID (two artists can share a name). The name only for
// cards from before v3, which have none
export function cardId(card: Pick<RecommendationCard, "artist" | "mbid">): string {
  return card.mbid ?? normalizeArtistName(card.artist);
}

// Pending cards' ids, nearest to the record being viewed first. Next before previous, since
// visitors flip forward more than back
export function previewQueue(cards: RecommendationCard[], active: number): string[] {
  return cards
    .map((card, index) => ({ card, offset: index - active }))
    .filter(({ card }) => card.preview.status === "pending")
    .sort((a, b) => Math.abs(a.offset) - Math.abs(b.offset) || b.offset - a.offset)
    .map(({ card }) => cardId(card));
}

// loaded is keyed by cardId. A loaded preview wins over the card's own, so a retried error is
// replaced too
export function withPreviews(cards: RecommendationCard[], loaded: Record<string, CardPreview>): RecommendationCard[] {
  return cards.map((card) => {
    const preview = loaded[cardId(card)];
    return preview ? { ...card, ...preview } : card;
  });
}
