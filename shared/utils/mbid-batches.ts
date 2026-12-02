const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// MBIDs reach MusicBrainz and ListenBrainz in URLs and query strings, and some come from visitors
// (seed URLs). Only well-formed ones go upstream, each once, in batches the API accepts
export function mbidBatches(mbids: string[], size: number): string[][] {
  const valid = [...new Set(mbids)].filter((m) => MBID.test(m));
  const batches: string[][] = [];
  for (let i = 0; i < valid.length; i += size) batches.push(valid.slice(i, i + size));
  return batches;
}
