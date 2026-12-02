import { describe, expect, it } from "vitest";
import { ListenbrainzError } from "../listenbrainz/client";
import { MusicbrainzError } from "../musicbrainz/client";
import { logIfUpstreamFailure } from "./upstream-error";

function recordLog() {
  const lines: unknown[][] = [];
  return { log: (...args: unknown[]) => lines.push(args), lines };
}

describe("logIfUpstreamFailure", () => {
  it.each([
    new MusicbrainzError("artist search: HTTP 503", 503),
    new ListenbrainzError("similar-artists: HTTP 400, Invalid MBID", 400),
  ])("recognises a $name, so the route can answer 502", (err) => {
    expect(logIfUpstreamFailure(err, recordLog().log)).toBe(true);
  });

  // The route's 502 hides the cause from visitors; without this line in the logs, Last.fm's "Pro
  // Required" took a failed smoke run and a manual API call to find
  it("logs the upstream's own error and status", () => {
    const { log, lines } = recordLog();
    logIfUpstreamFailure(new MusicbrainzError("artist search: HTTP 503", 503), log);
    expect(lines).toEqual([["Upstream failed (MusicbrainzError, HTTP 503): artist search: HTTP 503"]]);
  });

  it("leaves other errors alone and logs nothing", () => {
    const { log, lines } = recordLog();
    expect(logIfUpstreamFailure(new Error("db down"), log)).toBe(false);
    expect(logIfUpstreamFailure("oops", log)).toBe(false);
    expect(lines).toEqual([]);
  });
});
