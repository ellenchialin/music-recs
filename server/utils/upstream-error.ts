import { LastfmError } from "../lastfm/client";
import { ListenbrainzError } from "../listenbrainz/client";
import { MusicbrainzError } from "../musicbrainz/client";

// Routes answer an upstream failure with a generic 502 (its own message isn't the visitor's to
// read), so the cause has to reach the server log here. Before this, Last.fm's "Pro Required" left
// no trace
export function logIfUpstreamFailure(err: unknown, log: (...args: unknown[]) => void = console.error): boolean {
  if (!(err instanceof LastfmError || err instanceof MusicbrainzError || err instanceof ListenbrainzError)) return false;
  log(`Upstream failed (${err.name}, HTTP ${err.status}): ${err.message}`);
  return true;
}
