const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// MBIDs reach MusicBrainz, ListenBrainz and uuid columns, and some come from visitors (seed URLs).
// Only well-formed ones go further, each once
export function validMbids(mbids: string[]): string[] {
  return [...new Set(mbids)].filter((m) => MBID.test(m));
}

// The same, in batches the API accepts
export function mbidBatches(mbids: string[], size: number): string[][] {
  const valid = validMbids(mbids);
  const batches: string[][] = [];
  for (let i = 0; i < valid.length; i += size) batches.push(valid.slice(i, i + size));
  return batches;
}
