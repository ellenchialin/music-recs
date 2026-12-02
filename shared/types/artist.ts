// An artist as the pages carry it: the name to show and the MusicBrainz ID that says which artist
// it is (two Steve Lacys share a name). mbid is null for a name not resolved yet: an old link,
// or a name the By vibe agent picked; the recommendations page asks which artist it meant
export type ArtistRef = { name: string; mbid: string | null };
