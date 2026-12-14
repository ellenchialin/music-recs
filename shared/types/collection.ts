// GET/PUT/DELETE /api/collection responses (server/contracts/collection.ts), as the client uses them

export type SavedSong = {
  itunesId: number;
  artistMbid: string;
  artist: string;
  title: string;
  previewUrl: string | null;
  artworkUrl: string | null;
  addedAt: string;
};

export type Collection = { name: string; songs: SavedSong[]; limit: number };

// GET /api/trending (server/contracts/trending.ts)
export type TrendingSong = Omit<SavedSong, "addedAt"> & { saves: number; lastSavedAt: string };
export type Trending = { songs: TrendingSong[] };
