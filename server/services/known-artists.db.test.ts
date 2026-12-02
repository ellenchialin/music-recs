import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db/client";
import { mbArtistSimilar, mbArtists } from "../db/schema";
import { normalizeArtistName } from "../../shared/utils/normalize-artist-name";
import { searchKnownArtists } from "./known-artists";

const db = getDb();

// Readable fake MBIDs: id(1) = 00000000-0000-4000-8000-000000000001
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Seeds people looked up (with listener counts), and the similar-artist lists they brought in
const ARTISTS: [number, string, number | null, string | null][] = [
  [1, "Tame Impala", 3_000_000, null],
  [2, "Kokoroko", 200_000, null],
  [3, "Radish", 50_000, null],
  [4, "Radiohead", null, null],
  [5, "Pond", null, "Australian psych rock band"],
  [6, "Radio Dept.", null, null],
  [7, "Ezra Collective", null, null],
  [8, "100% Leather", null, null],
  [9, "Steve Lacy", 900_000, "US singer, guitarist"],
  [10, "Steve Lacy", 20_000, "US jazz saxophonist"],
];

beforeEach(async () => {
  await db.execute(sql`truncate mb_artists cascade`);
  await db.insert(mbArtists).values(
    ARTISTS.map(([n, name, listeners, disambiguation]) => ({ mbid: id(n), name, nameNorm: normalizeArtistName(name), listeners, disambiguation })),
  );
  const similar = (artist: number, others: number[]) => others.map((n) => ({ artistMbid: id(artist), similarMbid: id(n), match: 0.5 }));
  await db.insert(mbArtistSimilar).values([...similar(1, [4, 5, 6]), ...similar(2, [4, 7, 8]), ...similar(3, [4])]);
});

const names = async (typed: string) => (await searchKnownArtists(db, typed)).map((s) => s.name);

describe("searchKnownArtists", () => {
  it("finds names that start with what's typed, most often recommended first", async () => {
    expect(await names("radi")).toEqual(["Radiohead", "Radio Dept.", "Radish"]);
  });

  it("matches the start of a later word, not the middle of one", async () => {
    expect(await names("collect")).toEqual(["Ezra Collective"]);
    expect(await names("head")).toEqual([]);
  });

  it("gives each artist's MBID, disambiguation and listener count (null when not looked up)", async () => {
    expect(await searchKnownArtists(db, "ta")).toEqual([{ name: "Tame Impala", mbid: id(1), disambiguation: null, listeners: 3_000_000 }]);
    expect((await searchKnownArtists(db, "pon"))[0]).toEqual({ name: "Pond", mbid: id(5), disambiguation: "Australian psych rock band", listeners: null });
  });

  it("lists same-name artists separately, the one with more listeners first", async () => {
    expect((await searchKnownArtists(db, "steve")).map((s) => s.disambiguation)).toEqual(["US singer, guitarist", "US jazz saxophonist"]);
  });

  it("treats % and _ as plain characters", async () => {
    expect(await names("100%")).toEqual(["100% Leather"]);
    expect(await names("_")).toEqual([]);
  });

  it("needs at least two characters", async () => {
    expect(await names("r")).toEqual([]);
  });
});
