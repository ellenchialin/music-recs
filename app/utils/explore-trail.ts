import type { ArtistRef } from "~~/shared/types/artist";
import type { RecommendationsResult } from "~~/shared/types/recommendations";

// The Explore path (seeds › Pond › GUM). Each level keeps the artist it came from (null for the
// user's seeds), its result, and the record being viewed. Pure functions; arrays are never mutated

export const MAX_EXPLORE_DEPTH = 3;

export type TrailLevel = { artist: ArtistRef | null; result: RecommendationsResult; index: number };
export type Trail = TrailLevel[];

// Level 0 doesn't count toward MAX_EXPLORE_DEPTH
export function canExplore(trail: Trail): boolean {
  return trail.length - 1 < MAX_EXPLORE_DEPTH;
}

export function exploreFrom(trail: Trail, artist: ArtistRef, result: RecommendationsResult): Trail {
  return [...trail, { artist, result, index: 0 }];
}

// Seeds plus every record shown so far, as MBIDs, so each level shows new artists. Seeds without
// one never get here: the page resolves them first
export function excludedFor(trail: Trail, seeds: ArtistRef[]): string[] {
  const mbids = [...seeds.map((s) => s.mbid), ...trail.flatMap((level) => level.result.recommendations.map((c) => c.mbid))];
  return [...new Set(mbids.filter((m): m is string => Boolean(m)))];
}

export function backTo(trail: Trail, level: number): Trail {
  return trail.slice(0, level + 1);
}
