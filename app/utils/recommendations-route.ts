import type { LocationQuery, RouteLocationRaw } from "vue-router";
import type { ArtistRef } from "~~/shared/types/artist";
import { normalizeArtistName } from "~~/shared/utils/normalize-artist-name";
import { DEFAULT_POPULARITY, POPULARITY_SETTINGS, type Popularity } from "~~/shared/types/popularity";
import { MAX_SEEDS } from "~/stores/seeds";
import { MAX_EXPLORE_DEPTH } from "./explore-trail";

// /recommendations?seed=Jungle&mbid=6bbb…&explore=Pond&exploreMbid=1a2b…&popularity=obscure
// Names and MBIDs side by side, paired by position: the name keeps the link readable, the MBID says
// which artist (decision 2 in docs/plans/replace-lastfm.md). A blank MBID marks a name not
// resolved yet (links from before v3). The URL is the source of truth for recommendations, so
// back, reload and shared links all work. Taste Check and Stats carry the same seeds

export type RecommendationsQuery = { seeds: ArtistRef[]; explore: ArtistRef[]; popularity: Popularity };

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// A query value can be a string, an array or null; keeps blanks so positions still pair up
function values(value: LocationQuery[string] | undefined): string[] {
  const list = Array.isArray(value) ? value : [value];
  return list.map((v) => (typeof v === "string" ? v.trim() : ""));
}

function pair(names: LocationQuery[string] | undefined, mbids: LocationQuery[string] | undefined): ArtistRef[] {
  const ids = values(mbids).map((m) => m.toLowerCase());
  return values(names).flatMap((name, i) => (name ? [{ name, mbid: MBID.test(ids[i] ?? "") ? ids[i]! : null }] : []));
}

// The same artist twice: same MBID, or the same name when neither has one
function unique(list: ArtistRef[]): ArtistRef[] {
  const seen = new Set<string>();
  return list.filter((artist) => {
    const key = artist.mbid ?? `name:${normalizeArtistName(artist.name)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// URLs can be hand-edited: ignore extras rather than break. null without seeds
export function parseRecommendationsQuery(query: LocationQuery): RecommendationsQuery | null {
  const seeds = unique(pair(query.seed, query.mbid)).slice(0, MAX_SEEDS);
  if (!seeds.length) return null;
  const explored = pair(query.explore, query.exploreMbid).slice(0, MAX_EXPLORE_DEPTH);
  // Exploring goes by MBID; a level without one ends the path there
  const unresolved = explored.findIndex((a) => a.mbid === null);
  const explore = unresolved === -1 ? explored : explored.slice(0, unresolved);
  return { seeds, explore, popularity: popularityOf(query.popularity) };
}

function popularityOf(value: LocationQuery[string] | undefined): Popularity {
  return POPULARITY_SETTINGS.find((setting) => setting === value) ?? DEFAULT_POPULARITY;
}

// Left out of the URL in the middle, so links from before the slider stay the same
const popularityQuery = (popularity: Popularity) => (popularity === DEFAULT_POPULARITY ? {} : { popularity });

// mbid only when some artist has one, so a names-only link stays as short as before
function artistsQuery(artists: ArtistRef[], nameKey: string, mbidKey: string) {
  if (!artists.length) return {};
  const names = { [nameKey]: artists.map((a) => a.name) };
  return artists.some((a) => a.mbid) ? { ...names, [mbidKey]: artists.map((a) => a.mbid ?? "") } : names;
}
const seedsQuery = (seeds: ArtistRef[]) => artistsQuery(seeds, "seed", "mbid");

export function recommendationsLocation(
  seeds: ArtistRef[],
  explore: ArtistRef[] = [],
  popularity: Popularity = DEFAULT_POPULARITY,
): RouteLocationRaw {
  return {
    path: "/recommendations",
    query: { ...seedsQuery(seeds), ...artistsQuery(explore, "explore", "exploreMbid"), ...popularityQuery(popularity) },
  };
}

// Home with the seeds, so the input shows them for editing
export function homeLocation(seeds: ArtistRef[]): RouteLocationRaw {
  return { path: "/", query: seedsQuery(seeds) };
}

// The Taste Check (a blind test) for the same seeds
export function tasteCheckLocation(seeds: ArtistRef[], popularity: Popularity = DEFAULT_POPULARITY): RouteLocationRaw {
  return { path: "/taste-check", query: { ...seedsQuery(seeds), ...popularityQuery(popularity) } };
}

// Everyone's results. The seeds only lead back: the numbers are the same for every visitor
export function resultsLocation(seeds: ArtistRef[], popularity: Popularity = DEFAULT_POPULARITY): RouteLocationRaw {
  return { path: "/stats", query: seeds.length ? { ...seedsQuery(seeds), ...popularityQuery(popularity) } : {} };
}

export function seedsLabel(seeds: ArtistRef[]): string {
  return seeds.map((s) => s.name).join(" + ");
}
