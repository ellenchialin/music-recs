import { describe, expect, it } from "vitest";
import { LastfmError } from "../lastfm/client";
import { ListenbrainzError } from "../listenbrainz/client";
import { MusicbrainzError } from "../musicbrainz/client";
import { logIfUpstreamFailure } from "./upstream-error";

function recordLog() {
  const lines: unknown[][] = [];
  return { log: (...args: unknown[]) => lines.push(args), lines };
}

describe("logIfUpstreamFailure", () => {
  it.each([
    new LastfmError("artist.getSimilar: Pro Required", 403, 33),
    new MusicbrainzError("artist search: HTTP 503", 503),
    new ListenbrainzError("similar-artists: HTTP 400, Invalid MBID", 400),
  ])("recognises a $name, so the route can answer 502", (err) => {
    expect(logIfUpstreamFailure(err, recordLog().log)).toBe(true);
  });

  // The route's 502 hides the cause from visitors; without this line in the logs, "Pro Required"
  // took a failed smoke run and a manual API call to find
  it("logs the upstream's own error and status", () => {
    const { log, lines } = recordLog();
    logIfUpstreamFailure(new LastfmError("artist.getSimilar: Pro Required", 403, 33), log);
    expect(lines).toEqual([["Upstream failed (LastfmError, HTTP 403): artist.getSimilar: Pro Required"]]);
  });

  it("leaves other errors alone and logs nothing", () => {
    const { log, lines } = recordLog();
    expect(logIfUpstreamFailure(new Error("db down"), log)).toBe(false);
    expect(logIfUpstreamFailure("oops", log)).toBe(false);
    expect(lines).toEqual([]);
  });
});
