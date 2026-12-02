import { normalizeArtistName } from "../../shared/utils/normalize-artist-name";

// The prompt for LLM-written recommendation reasons, and the checks on what comes back.
// Bump REASONS_PROMPT_VERSION whenever the prompt changes: it's part of the cache key, so old
// reasons are ignored rather than mixed with new ones
export const REASONS_PROMPT_VERSION = "2";

// The reason replaces the one-line "Similar to …" under the record. The prompt asks for
// TARGET_REASON_LENGTH so it fits one line; anything over MAX_REASON_LENGTH is dropped
export const TARGET_REASON_LENGTH = 60;
export const MAX_REASON_LENGTH = 80;

export type ReasonsInput = {
  seeds: { name: string; tags: string[] }[];
  records: { artist: string; sources: string[]; track: string | null }[];
};

export type ReasonEntry = { artist: string; reason: string | null };

const SYSTEM = `You write one-line reasons for music recommendations. A listener picked some artists they like, and the site recommended other artists that ListenBrainz listeners play alongside them.

For each recommended artist, say why this listener might like it in ${TARGET_REASON_LENGTH} characters or fewer. Describe the music: its sound, genre, mood, texture or energy, and how it relates to what the listener likes. Be specific and plain, like a friend at a record shop.

Describe the sound, not the biography. Don't state hometowns, countries, instruments, labels, band members, collaborations, awards, quotes, chart history or dates unless they appear in the input. If you don't know an artist's music well enough to describe it, give null for it.

Don't name the recommended artist, don't start with "If you like", and don't use emojis or quotation marks. Write in English.`;

const listFormat = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

export function buildReasonsPrompt({ seeds, records }: ReasonsInput): { system: string; user: string } {
  const seedLines = seeds.map((s) => `- ${s.name}${s.tags.length ? ` (${s.tags.join(", ")})` : ""}`);
  const recordLines = records.map(
    (r) => `- ${r.artist}, similar to ${listFormat.format(r.sources)}${r.track ? `, track "${r.track}"` : ""}`,
  );
  const user = ["The listener likes:", ...seedLines, "", "Recommended artists:", ...recordLines].join("\n");
  return { system: SYSTEM, user };
}

// A reason the record can show, or null when the model gave none or an unusable one (empty, too
// long for the line, or more than one line)
export function usableReason(reason: string | null): string | null {
  const trimmed = reason?.trim();
  return trimmed && trimmed.length <= MAX_REASON_LENGTH && !trimmed.includes("\n") ? trimmed : null;
}

// Seeds in any order share reasons (MBIDs since v3, so the case-folding only matters for old keys)
export function seedKey(seeds: string[]): string {
  return JSON.stringify([...new Set(seeds.map(normalizeArtistName))].sort());
}
