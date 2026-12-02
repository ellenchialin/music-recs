import { normalizeArtistName } from "../../shared/utils/normalize-artist-name";
import type { RatingStats, VersionStats } from "../../shared/types/stats";
import genres from "../musicbrainz/genres.json" with { type: "json" };
import { tagKey } from "./tag-key";

export type Song = { artist: string; title: string; previewUrl: string };
export type RoundSong = Song & { isRecommended: boolean };

// Last.fm tags are user-entered; these describe the listener, not the music
const NOT_GENRES = new Set(["seenlive", "favorites", "favourites", "favorite", "favourite", "albumsiown", "spotify"]);

// MusicBrainz's curated genre list (pnpm record:genres), by tagKey so "Hip-Hop" matches "hip hop"
const MUSICBRAINZ_GENRES = new Set(genres.map(tagKey));
export const isMusicbrainzGenre = (tag: string) => MUSICBRAINZ_GENRES.has(tagKey(tag));

// The genre the control songs come from: the tag shared by the most seeds, counting spellings
// like "j-pop" and "JPop" as one. Ties go to the first seed's order. isGenre: which tags count
// (v3 passes isMusicbrainzGenre; MusicBrainz tags also hold things like "british")
export function pickTopTag(seedTags: string[][], isGenre: (tag: string) => boolean = () => true): string | null {
  const counts = new Map<string, { tag: string; seeds: number }>();
  for (const tags of seedTags) {
    for (const key of new Set(tags.map(tagKey))) {
      const first = tags.find((t) => tagKey(t) === key)!;
      if (!key || NOT_GENRES.has(key) || !isGenre(first)) continue;
      const entry = counts.get(key) ?? { tag: first, seeds: 0 };
      entry.seeds++;
      counts.set(key, entry);
    }
  }
  let best: { tag: string; seeds: number } | null = null;
  for (const entry of counts.values()) if (!best || entry.seeds > best.seeds) best = entry;
  return best?.tag ?? null;
}

function takeRandom<T>(items: T[], count: number, random: () => number): T[] {
  const pool = [...items];
  const taken: T[] = [];
  while (taken.length < count && pool.length) taken.push(pool.splice(Math.floor(random() * pool.length), 1)[0]!);
  return taken;
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

// Three songs, one or two of them recommended, in random order. Randomness is passed in for tests.
// null when there aren't enough songs with previews
function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(key(item)) && Boolean(seen.add(key(item))));
}

export function pickRound({
  recommended,
  control,
  random,
}: {
  recommended: Song[];
  control: Song[];
  random: () => number;
}): RoundSong[] | null {
  // One preview never plays twice: same-name artists with different MBIDs can lead to the same
  // iTunes artist, and a repeat would tell the listener both copies are in one group. A control
  // song may not be any recommended song, picked for this round or not
  const recommendedOnce = uniqueBy(recommended, (s) => s.previewUrl);
  const recommendedUrls = new Set(recommendedOnce.map((s) => s.previewUrl));
  const wanted = random() < 0.5 ? 1 : 2;
  const fromRecommended = takeRandom(recommendedOnce, Math.min(wanted, recommendedOnce.length), random);
  const taken = new Set(fromRecommended.map((s) => normalizeArtistName(s.artist)));
  const fromControl = takeRandom(
    uniqueBy(control, (s) => s.previewUrl).filter((s) => !recommendedUrls.has(s.previewUrl) && !taken.has(normalizeArtistName(s.artist))),
    3 - fromRecommended.length,
    random,
  );
  if (fromRecommended.length === 0 || fromRecommended.length + fromControl.length < 3) return null;
  return shuffle(
    [...fromRecommended.map((s) => ({ ...s, isRecommended: true })), ...fromControl.map((s) => ({ ...s, isRecommended: false }))],
    random,
  );
}

export type RatedItem = { visitorId: string; algoVersion: string; isRecommended: boolean; rating: number };

export type GroupedItem = Omit<RatedItem, "algoVersion"> & { group: string };
export type GroupStats = RatingStats & { group: string };

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Two-sided 95% Student's t critical values for 1–30 degrees of freedom; beyond that ≈ 1.96
const T_95 = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11,
  2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];

function confidenceInterval(values: number[]): [number, number] | null {
  if (values.length < 2) return null;
  const m = mean(values);
  const sd = Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / (values.length - 1));
  const t = T_95[values.length - 2] ?? 1.96;
  const half = (t * sd) / Math.sqrt(values.length);
  return [m - half, m + half];
}

// Each visitor counts once: average their own ratings per kind first, so one heavy player
// can't outweigh everyone. Visitors who rated only one kind are left out
export function computeStats(items: RatedItem[]): VersionStats[] {
  return computeGroupStats(items.map(({ algoVersion, ...item }) => ({ ...item, group: algoVersion }))).map(
    ({ group, ...stats }) => ({ algoVersion: group, ...stats }),
  );
}

// The same statistics for any grouping (algorithm version, slider setting). Groups come back in
// `order` when given, by name otherwise; a group nobody fully rated is left out
export function computeGroupStats(items: GroupedItem[], order?: readonly string[]): GroupStats[] {
  const byGroup = new Map<string, Map<string, GroupedItem[]>>();
  for (const item of items) {
    const visitors = byGroup.get(item.group) ?? new Map<string, GroupedItem[]>();
    visitors.set(item.visitorId, [...(visitors.get(item.visitorId) ?? []), item]);
    byGroup.set(item.group, visitors);
  }
  const position = (group: string) => (order ? order.indexOf(group) : 0);

  return [...byGroup.entries()]
    .sort(([a], [b]) => position(a) - position(b) || a.localeCompare(b))
    .flatMap(([group, visitors]) => {
      const included = [...visitors.values()].filter((v) => v.some((i) => i.isRecommended) && v.some((i) => !i.isRecommended));
      if (included.length === 0) return [];
      const ratings = included.flat();
      const ratingsOf = (rec: boolean, list: GroupedItem[]) => list.filter((i) => i.isRecommended === rec).map((i) => i.rating);
      const recommended = included.map((v) => mean(ratingsOf(true, v)));
      const control = included.map((v) => mean(ratingsOf(false, v)));
      const differences = recommended.map((r, i) => r - control[i]!);
      return [
        {
          group,
          visitors: included.length,
          ratings: ratings.length,
          recommendedMean: mean(recommended),
          controlMean: mean(control),
          difference: mean(differences),
          ci: confidenceInterval(differences),
        },
      ];
    });
}
