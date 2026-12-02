import { describe, expect, it } from "vitest";
import artistsJungle from "../itunes/fixtures/artists-jungle.json";
import artistsSteveLacy from "../itunes/fixtures/artists-steve-lacy.json";
import lookup from "../itunes/fixtures/lookup-songs.json";
import { artistSearchResponse, lookupResponse, type ItunesSong } from "../itunes/schemas";
import { pickArtistSong, pickItunesArtist } from "./pick-itunes-song";

const jungles = artistSearchResponse.parse(artistsJungle.body);
const steveLacys = artistSearchResponse.parse(artistsSteveLacy.body);
const songs = lookupResponse.parse(lookup.body);

describe("pickItunesArtist", () => {
  it("picks the same-name artist whose genre is among the MusicBrainz tags", () => {
    expect(pickItunesArtist(steveLacys, { name: "Steve Lacy", tags: ["soul", "r&b", "funk"] })).toBe(1210275020);
    expect(pickItunesArtist(jungles, { name: "Jungle", tags: ["electronic", "funk", "nu-disco"] })).toBe(825833522);
  });

  it("matches a genre inside a longer tag", () => {
    expect(pickItunesArtist(steveLacys, { name: "Steve Lacy", tags: ["free jazz", "avant-garde"] })).not.toBe(1210275020);
  });

  it("matches genres and tags spelled differently (Hip-Hop/Rap and hip hop)", () => {
    expect(pickItunesArtist(jungles, { name: "Jungle", tags: ["hip hop"] })).toBe(1372483140);
  });

  // iTunes ranks the best-known first; without tags to go on, that's the likeliest
  it("takes iTunes' first exact match when no genre settles it", () => {
    expect(pickItunesArtist(jungles, { name: "Jungle", tags: [] })).toBe(825833522);
  });

  it("ignores case and spacing in the name", () => {
    expect(pickItunesArtist(steveLacys, { name: "  steve lacy ", tags: [] })).toBe(1210275020);
  });

  it("never picks a different artist whose name only starts the same", () => {
    expect(pickItunesArtist(steveLacys, { name: "Steve Lacy Quartet II", tags: [] })).toBeNull();
    expect(pickItunesArtist(jungles, { name: "Jungle Brothers", tags: [] })).toBeNull();
  });

  it("matches names that differ only in accents", () => {
    const artists = [{ id: 1, name: "Altın Gün", genre: "Rock" }];
    expect(pickItunesArtist(artists, { name: "Altin Gün", tags: [] })).toBe(1);
  });
});

const song = (name: string, extra: Partial<ItunesSong> = {}): ItunesSong => ({
  id: name.length,
  name,
  artist: "Jungle",
  artistId: 825833522,
  album: null,
  previewUrl: `https://audio.example/${encodeURIComponent(name)}.m4a`,
  artworkUrl: null,
  ...extra,
});

describe("pickArtistSong", () => {
  it("takes the artist's most popular song", () => {
    expect(pickArtistSong(songs, 825833522)?.name).toBe("Casio");
  });

  it("skips songs by other artists that only feature this one", () => {
    const picked = pickArtistSong(songs, 53698);
    expect(picked?.artistId).toBe(53698);
    expect(songs.filter((s) => s.artistId === 53698)[0]).toEqual(picked);
  });

  it("skips remixes and live versions while a studio song exists", () => {
    const list = [song("Casio (DJ Streaks Remix)"), song("Busy Earnin' (Live)"), song("Back On 74 [Live at KEXP]"), song("Happy Man")];
    expect(pickArtistSong(list, 825833522)?.name).toBe("Happy Man");
  });

  it("doesn't take a title that only contains the word live as a live version", () => {
    expect(pickArtistSong([song("Live Forever"), song("Casio")], 825833522)?.name).toBe("Live Forever");
  });

  it("falls back to a remix or live version when that's all there is", () => {
    expect(pickArtistSong([song("Casio (Live)"), song("Casio (Remix)")], 825833522)?.name).toBe("Casio (Live)");
  });

  it("skips songs without a preview", () => {
    expect(pickArtistSong([song("Casio", { previewUrl: null }), song("Happy Man")], 825833522)?.name).toBe("Happy Man");
  });

  it("gives null when none of the songs is this artist's", () => {
    expect(pickArtistSong(songs, 1)).toBeNull();
    expect(pickArtistSong([], 825833522)).toBeNull();
  });
});
