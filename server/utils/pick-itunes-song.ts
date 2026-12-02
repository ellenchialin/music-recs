import type { ItunesArtist, ItunesSong } from "../itunes/schemas";
import { lookalikeKey } from "../../shared/utils/lookalike-key";
import { normalizeArtistName } from "../../shared/utils/normalize-artist-name";

// v3 finds a record's song in two steps: which iTunes artist this is, then that artist's song.
// Used when MusicBrainz has no Apple Music link to give the iTunes artist ID directly

// iTunes often has several artists with the same name (ten called Jungle, three Steve Lacy).
// Among exact name matches, the first whose iTunes genre appears in the MusicBrainz tags; with no
// genre to go on, iTunes' first, its best-known. A different name (Jungle Brothers) never matches.
// Accents are ignored only when nothing matches with them ("Altin Gün", "Altın Gün")
export function pickItunesArtist(artists: ItunesArtist[], want: { name: string; tags: string[] }): number | null {
  const same = sameName(artists, want.name, normalizeArtistName);
  const matches = same.length > 0 ? same : sameName(artists, want.name, lookalikeKey);
  if (matches.length === 0) return null;

  const tags = want.tags.map(squash);
  const byGenre = matches.find((a) => genreWords(a.genre).some((word) => tags.some((tag) => tag.includes(word))));
  return (byGenre ?? matches[0]!).id;
}

function sameName(artists: ItunesArtist[], name: string, key: (s: string) => string) {
  const wanted = key(name);
  return artists.filter((a) => key(a.name) === wanted);
}

// "Hip-Hop/Rap" → ["hiphop", "rap"], so it meets the tag "hip hop"; "R&B/Soul" → ["rb", "soul"]
function genreWords(genre: string | null): string[] {
  return (genre ?? "").split("/").map(squash).filter(Boolean);
}

function squash(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

// "Casio (DJ Streaks Remix)", "Busy Earnin' (Live)", "Back On 74 [Live at KEXP]", "Song - Live".
// Only as a version marker: "Live Forever" is a studio song
const REMIX = /\bremix\b/i;
const LIVE = /[([]\s*live\b|\s-\s*live\b/i;

// The artist's own song (a lookup also returns songs by others featuring them) with a preview, in
// iTunes' order, which is most popular first. A remix or live version only when that's all there is
export function pickArtistSong(songs: ItunesSong[], artistId: number): ItunesSong | null {
  const own = songs.filter((s) => s.artistId === artistId && s.previewUrl !== null);
  return own.find((s) => !REMIX.test(s.name) && !LIVE.test(s.name)) ?? own[0] ?? null;
}
