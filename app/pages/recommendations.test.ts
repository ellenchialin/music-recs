import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError } from "h3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardPreview, RecommendationCard, RecommendationsResult } from "~~/shared/types/recommendations";
import type { Suggestion } from "~~/shared/utils/suggestion-match";
import RecommendationsPage from "./recommendations.vue";

// The fake APIs speak MBIDs like the real ones; m(name) gives each name its own fake MBID and
// nameOf turns one back, so the assertions below can stay in names
const ids = new Map<string, string>();
const m = (name: string) => {
  if (!ids.has(name)) ids.set(name, `00000000-0000-4000-8000-${String(ids.size + 1).padStart(12, "0")}`);
  return ids.get(name)!;
};
const nameOf = (mbid: string) => [...ids].find(([, id]) => id === mbid)?.[0] ?? `unknown:${mbid}`;
// A query string part for artists: names and MBIDs side by side, as the page builds them
const artistParams = (names: string[], nameKey = "seed", mbidKey = "mbid") =>
  [...names.map((n) => `${nameKey}=${encodeURIComponent(n)}`), ...names.map((n) => `${mbidKey}=${m(n)}`)].join("&");
const at = (seeds: string[], explore: string[] = []) =>
  `/recommendations?${artistParams(seeds)}${explore.length ? `&${artistParams(explore, "explore", "exploreMbid")}` : ""}`;

// Fake API: "Gone" (an MBID MusicBrainz dropped) → 404; "Quiet" has no similar artists yet; user
// seeds → Khruangbin, Nowhere; exploring X → "X Friend 1", "X Friend 2"; exploring Nowhere →
// nothing new. Records every request, in names
let requests: { seeds: string[]; exclude: string[] }[] = [];
// The slider setting each request carried (null in the middle), in the same order as `requests`
let popularityRequests: (string | null)[] = [];
let gate: Promise<void> | null = null;
let throttled = false;
const card = (artist: string): RecommendationCard => ({
  artist,
  mbid: m(artist),
  score: 0.2,
  sources: ["Tame Impala"],
  track: { title: `${artist} Hit`, artworkUrl: null },
  preview: { status: "unavailable" },
});
// The seed "Slow Lane" gets cards whose previews aren't cached yet
const pendingCard = (artist: string): RecommendationCard => ({ ...card(artist), track: null, preview: { status: "pending" } });
registerEndpoint("/api/recommendations", async (event) => {
  if (gate) await gate;
  const query = new URLSearchParams(event.path.split("?")[1]);
  const seeds = query.getAll("seed").map(nameOf);
  const exclude = query.getAll("exclude").map(nameOf);
  requests.push({ seeds, exclude });
  popularityRequests.push(query.get("popularity"));
  if (throttled) throw createError({ statusCode: 429, statusMessage: "Too many requests, try again in a minute" });
  if (seeds.includes("Gone")) throw createError({ statusCode: 404, data: { seed: m("Gone") } });
  const seed = seeds[0]!;
  const artists =
    seed === "Quiet" ? [] : !exclude.length ? ["Khruangbin", "Nowhere"] : seed === "Nowhere" ? [] : [`${seed} Friend 1`, `${seed} Friend 2`];
  const result: RecommendationsResult = {
    algoVersion: "v2",
    popularity: (query.get("popularity") as RecommendationsResult["popularity"] | null) ?? "balanced",
    seeds: query.getAll("seed"),
    recommendations:
      seed === "Slow Lane"
        ? ["Pond", "MGMT"].map(pendingCard)
        : seed === "Deep Crate"
          ? ["Pond", "MGMT", "Khruangbin", "Nowhere", "Bonobo", "Kiasmos"].map(pendingCard)
          : artists.map(card),
  };
  return result;
});

const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

// Fake preview API, streamed like the real one: every artist has "<artist> Hit"; artists in
// failures come back as an error that many times. previewHold pauses the stream before its first
// preview or after it until previewGate opens; previewDrop ends it after the first, without
// "done". Records each request's artists, in order
let previewRequests: string[][] = [];
let failures: Record<string, number> = {};
let previewHold: "before" | "after-first" | null = null;
let previewGate: Promise<void> = Promise.resolve();
let previewDrop = false;
registerEndpoint("/api/previews", (event) => {
  const artists = new URLSearchParams(event.path.split("?")[1]).getAll("artist").map(nameOf);
  previewRequests.push(artists);
  const hold = previewHold;
  const events = artists.map((artist) => {
    if ((failures[artist] ?? 0) > 0) {
      failures[artist]!--;
      return sse("preview", { mbid: m(artist), track: null, preview: { status: "error" } });
    }
    const found: CardPreview = {
      track: { title: `${artist} Hit`, artworkUrl: null },
      preview: { status: "available", url: `https://audio.example/${encodeURIComponent(artist)}.m4a` },
    };
    return sse("preview", { mbid: m(artist), ...found });
  });
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      if (hold === "before") await previewGate;
      controller.enqueue(encoder.encode(events[0]!));
      if (previewDrop) return controller.close();
      if (hold === "after-first") await previewGate;
      controller.enqueue(encoder.encode(events.slice(1).join("") + sse("done", {})));
      controller.close();
    },
  });
});
const holdPreviews = (where: "before" | "after-first") => {
  let release = () => {};
  previewGate = new Promise((resolve) => (release = resolve));
  previewHold = where;
  return () => release();
};

// Fake reasons API, streamed like the real one: a reason for Khruangbin, none for Nowhere.
// reasonsMode "fail" stops after Khruangbin; "limit" says the day's AI calls are used up.
// Records each query, and which record was on screen (first)
let reasonRequests: { seeds: string[]; exclude: string[] }[] = [];
let reasonPopularity: (string | null)[] = [];
let reasonFirst: (string | null)[] = [];
let reasonsMode: "ok" | "fail" | "limit" = "ok";
registerEndpoint("/api/reasons", async (event) => {
  const query = new URLSearchParams(event.path.split("?")[1]);
  reasonRequests.push({ seeds: query.getAll("seed").map(nameOf), exclude: query.getAll("exclude").map(nameOf) });
  reasonPopularity.push(query.get("popularity"));
  const first = query.get("first");
  reasonFirst.push(first && nameOf(first));
  if (reasonsMode === "limit") return sse("stopped", { why: "limit" });
  const khruangbin = sse("reason", { artist: "Khruangbin", mbid: m("Khruangbin"), reason: "Same hazy, groove-first guitar." });
  if (reasonsMode === "fail") return khruangbin + sse("stopped", { why: "failed" });
  return khruangbin + sse("reason", { artist: "Nowhere", mbid: m("Nowhere"), reason: null }) + sse("done", {});
});

// Fake type-ahead: two bands called Jungle, one Quiet; nothing for "Nobody"
let searches: string[] = [];
registerEndpoint("/api/artists/search", (event) => {
  const q = new URLSearchParams(event.path.split("?")[1]).get("q") ?? "";
  searches.push(q);
  if (q === "Quiet") return [{ name: "Quiet", mbid: m("Quiet"), disambiguation: "new local band", listeners: null }];
  if (q !== "Jungle") return [];
  const jungle = (mbid: string, disambiguation: string): Suggestion => ({ name: "Jungle", mbid, disambiguation, listeners: null });
  return [jungle(m("Jungle"), "UK modern soul collective"), jungle(m("Jungle (FR)"), "French hip hop group")];
});

beforeEach(() => {
  searches = [];
  reasonRequests = [];
  reasonPopularity = [];
  reasonFirst = [];
  reasonsMode = "ok";
  requests = [];
  popularityRequests = [];
  previewRequests = [];
  failures = {};
  previewHold = null;
  previewDrop = false;
  gate = null;
  throttled = false;
  // Levels live in useState and useAsyncData results persist per key in the Nuxt app
  clearNuxtState();
  clearNuxtData();
  Element.prototype.scrollIntoView = vi.fn();
});

// Tests share one router; a page left mounted would keep reacting to URL changes
const mounted: Page[] = [];
afterEach(() => {
  mounted.splice(0).forEach((page) => page.unmount());
});

const SEEDS = at(["Tame Impala", "Kokoroko"]);
const SLOW = at(["Slow Lane"]);
// Six records, none with a cached preview
const DEEP = at(["Deep Crate"]);
type Page = Awaited<ReturnType<typeof mountSuspended<typeof RecommendationsPage>>>;
const open = async (route: string) => {
  const page = await mountSuspended(RecommendationsPage, { route });
  mounted.push(page);
  return page;
};
const recordNames = (page: Page) =>
  page.findAll('[aria-roledescription="slide"]').map((r) => r.attributes("aria-label")!.split(": ")[1]);
const heading = (page: Page) => page.get("h1").text();
const crumbs = (page: Page) => page.findAll('nav[aria-label="Breadcrumb"] li').map((li) => li.text().replace("›", "").trim());
const crumbLink = (page: Page, text: string) =>
  page.findAll('nav[aria-label="Breadcrumb"] a').find((a) => a.text() === text)!;
const button = (page: Page, label: string) => page.findAll("button").find((b) => b.attributes("aria-label") === label);
// Compare parsed queries: Vue Router encodes spaces as "+"
const currentQuery = () => useRouter().currentRoute.value.query;
const SEEDS_QUERY = { seed: ["Tame Impala", "Kokoroko"], mbid: [m("Tame Impala"), m("Kokoroko")] };
// How the page writes the seeds into links (Vue Router encodes spaces as "+")
const SEEDS_HREF = `seed=Tame+Impala&seed=Kokoroko&mbid=${m("Tame Impala")}&mbid=${m("Kokoroko")}`;

describe("recommendations page", () => {
  it("recommends from the seeds in the URL", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toEqual(["Khruangbin", "Nowhere"]));
    expect(heading(page)).toBe("Recommended for you");
    expect(requests).toEqual([{ seeds: ["Tame Impala", "Kokoroko"], exclude: [] }]);
  });

  it("links home with the seeds so they can be changed", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(crumbs(page)).toEqual(["Home", "Tame Impala + Kokoroko"]));
    expect(crumbLink(page, "Home").attributes("href")).toBe(`/?${SEEDS_HREF}`);
  });

  it("links to a taste check of these seeds", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));
    // Asks the visitor's question rather than naming the feature
    const link = page.findAll("a").find((a) => a.text().includes("Fit your taste?"))!;
    expect(link.attributes("href")).toBe(`/taste-check?${SEEDS_HREF}`);
  });

  it("links to the saved songs with how many there are", async () => {
    useCollectionStore().$patch({ songs: [], loaded: true });
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));
    const link = page.findAll("a").find((a) => a.attributes("href") === "/collection")!;
    expect(link.text()).toBe("Saved (0) →");
    useCollectionStore().$patch({ loaded: false });
  });

  it("explores by adding a level to the URL", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));

    await button(page, "Explore artists like Khruangbin")!.trigger("click");

    await vi.waitFor(() => expect(heading(page)).toBe("More like Khruangbin"));
    expect(currentQuery()).toEqual({ ...SEEDS_QUERY, explore: ["Khruangbin"], exploreMbid: [m("Khruangbin")] });
    expect(recordNames(page)).toEqual(["Khruangbin Friend 1", "Khruangbin Friend 2"]);
    expect(crumbs(page)).toEqual(["Home", "Tame Impala + Kokoroko", "Khruangbin"]);
    expect(requests.at(-1)).toEqual({ seeds: ["Khruangbin"], exclude: ["Tame Impala", "Kokoroko", "Khruangbin", "Nowhere"] });
  });

  it("opens a shared link that explored a level", async () => {
    const page = await open(at(["Tame Impala", "Kokoroko"], ["Khruangbin"]));
    await vi.waitFor(() => expect(heading(page)).toBe("More like Khruangbin"));
    expect(requests).toEqual([
      { seeds: ["Tame Impala", "Kokoroko"], exclude: [] },
      { seeds: ["Khruangbin"], exclude: ["Tame Impala", "Kokoroko", "Khruangbin", "Nowhere"] },
    ]);
  });

  it("goes back along the breadcrumb without reloading", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));
    await button(page, "Next record")!.trigger("click");
    await button(page, "Previous record")!.trigger("click");
    await button(page, "Explore artists like Khruangbin")!.trigger("click");
    await vi.waitFor(() => expect(heading(page)).toBe("More like Khruangbin"));
    const calls = requests.length;

    // Clicking <a> doesn't navigate in happy-dom; check the href and navigate with the router
    const href = crumbLink(page, "Tame Impala + Kokoroko").attributes("href")!;
    expect(href).toBe(`/recommendations?${SEEDS_HREF}`);
    await useRouter().push(href);

    await vi.waitFor(() => expect(heading(page)).toBe("Recommended for you"));
    expect(currentQuery()).toEqual(SEEDS_QUERY);
    expect(requests).toHaveLength(calls);
  });

  it("hides Explore three levels deep", async () => {
    const page = await open(at(["Tame Impala", "Kokoroko"], ["Khruangbin", "Khruangbin Friend 1", "Khruangbin Friend 1 Friend 1"]));
    await vi.waitFor(() => expect(heading(page)).toBe("More like Khruangbin Friend 1 Friend 1"));
    expect(page.text()).not.toContain("Explore from here");
  });

  it("stays put when there is nothing new to explore", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));
    await button(page, "Next record")!.trigger("click");
    await button(page, "Explore artists like Nowhere")!.trigger("click");
    await vi.waitFor(() => expect(page.text()).toContain("No new artists here — try another record"));
    expect(currentQuery()).toEqual(SEEDS_QUERY);
    await button(page, "Previous record")!.trigger("click");
    await vi.waitFor(() => expect(page.text()).not.toContain("No new artists here"));
    expect(button(page, "Explore artists like Khruangbin")).toBeDefined();
  });

  // Links from before MBIDs, and By vibe picks, name an artist without saying which one
  it("asks which artist a name meant, then recommends from the one picked", async () => {
    const page = await open("/recommendations?seed=Jungle&seed=Kokoroko&mbid=&mbid=" + m("Kokoroko"));
    await vi.waitFor(() => expect(page.text()).toContain('Which "Jungle"?'));
    expect(page.text()).toContain("UK modern soul collective");
    expect(page.text()).toContain("French hip hop group");
    expect(requests).toEqual([]);

    await page.findAll("button").find((b) => b.text().includes("UK modern soul collective"))!.trigger("click");

    await vi.waitFor(() => expect(currentQuery()).toEqual({ seed: ["Jungle", "Kokoroko"], mbid: [m("Jungle"), m("Kokoroko")] }));
    await vi.waitFor(() => expect(recordNames(page)).toEqual(["Khruangbin", "Nowhere"]));
    expect(requests).toEqual([{ seeds: ["Jungle", "Kokoroko"], exclude: [] }]);
    expect(searches).toEqual(["Jungle"]);
  });

  // Review A1: the clicked button disappears with its panel, so focus fell back to the page body
  describe("focus after leaving the which-artist panel", () => {
    const openAttached = async (route: string) => {
      const page = await mountSuspended(RecommendationsPage, { route, attachTo: document.body });
      mounted.push(page);
      return page;
    };
    const focusedHeading = () => (document.activeElement?.tagName === "H1" ? document.activeElement.textContent?.trim() : null);

    it("moves focus to the records' heading after the visitor picks an artist", async () => {
      const page = await openAttached(`/recommendations?seed=Jungle&seed=Kokoroko&mbid=&mbid=${m("Kokoroko")}`);
      await vi.waitFor(() => expect(page.text()).toContain('Which "Jungle"?'));

      await page.findAll("button").find((b) => b.text().includes("UK modern soul collective"))!.trigger("click");

      await vi.waitFor(() => expect(focusedHeading()).toBe("Recommended for you"));
    });

    it("moves focus to the records' heading after the visitor removes a name", async () => {
      const page = await openAttached(`/recommendations?seed=Nobody&seed=Kokoroko&mbid=&mbid=${m("Kokoroko")}`);
      await vi.waitFor(() => expect(page.text()).toContain('Can\'t find "Nobody"'));

      await page.findAll("button").find((b) => b.text() === 'Remove "Nobody"')!.trigger("click");

      await vi.waitFor(() => expect(focusedHeading()).toBe("Recommended for you"));
    });

    it("moves focus to the next panel's heading when the picked artist has no listening data", async () => {
      const page = await openAttached(`/recommendations?seed=Quiet&mbid=`);
      await vi.waitFor(() => expect(page.text()).toContain('Which "Quiet"?'));

      await page.findAll("button").find((b) => b.text().includes("new local band"))!.trigger("click");

      await vi.waitFor(() => expect(focusedHeading()).toBe("Not enough listening data yet"));
    });
  });

  it("offers to remove a name no artist matches", async () => {
    const page = await open(`/recommendations?seed=Nobody&seed=Kokoroko&mbid=&mbid=${m("Kokoroko")}`);
    await vi.waitFor(() => expect(page.text()).toContain('Can\'t find "Nobody"'));

    await page.findAll("button").find((b) => b.text() === 'Remove "Nobody"')!.trigger("click");

    await vi.waitFor(() => expect(currentQuery()).toEqual({ seed: ["Kokoroko"], mbid: [m("Kokoroko")] }));
  });

  // An MBID merged or deleted on MusicBrainz since the link was shared
  it("names a seed MusicBrainz no longer knows and offers to remove it", async () => {
    const page = await open(at(["Gone", "Kokoroko"]));
    await vi.waitFor(() => expect(page.text()).toContain('Can\'t find "Gone"'));

    await page.findAll("button").find((b) => b.text() === 'Remove "Gone"')!.trigger("click");

    await vi.waitFor(() => expect(currentQuery()).toEqual({ seed: ["Kokoroko"], mbid: [m("Kokoroko")] }));
  });

  // ListenBrainz has no similar artists for very new or very local artists
  it("says when there isn't enough listening data for the seeds yet", async () => {
    const page = await open(at(["Quiet"]));
    await vi.waitFor(() => expect(page.text()).toContain("Not enough listening data yet"));
    expect(page.text()).toContain("There are no similar artists for Quiet yet");
    expect(page.find('[aria-roledescription="slide"]').exists()).toBe(false);
  });

  it("asks for an artist when the URL has no seeds", async () => {
    const page = await open("/recommendations");
    expect(page.text()).toContain("Pick an artist first");
    expect(page.find('a[href="/"]').exists()).toBe(true);
  });

  it("shows the turntable while loading", async () => {
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    const page = await open(SEEDS);
    expect(page.find('[role="status"]').text()).toContain("Finding recommendations");
    expect(page.find('[data-testid="vinyl-record"]').exists()).toBe(true);
    release();
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));
  });

  // Even when data is instant, so the turntable doesn't flash past
  it("plays the needle drop when arriving from home, then shows the records", async () => {
    useState("needle-drop").value = true;
    const page = await open(SEEDS);
    expect(page.find('[role="status"]').exists()).toBe(true);
    expect(page.findAll('[aria-roledescription="slide"]')).toHaveLength(0);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2), { timeout: 3000 });
    expect(page.find('[role="status"]').exists()).toBe(false);
  });

  it("shows the records right away on a direct visit", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2), { timeout: 300 });
  });

  it("asks to wait when there are too many requests", async () => {
    throttled = true;
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(page.text()).toContain("Too many requests"));
    expect(page.text()).not.toContain("Music data is unavailable");
    // Asking again at once would only spend the visitor's limit
    expect(requests).toHaveLength(1);

    throttled = false;
    await page.findAll("button").find((b) => b.text() === "Try again")!.trigger("click");
    await vi.waitFor(() => expect(recordNames(page)).toEqual(["Khruangbin", "Nowhere"]));
  });

  it("asks to wait when exploring hits the limit", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));
    throttled = true;
    await button(page, "Explore artists like Khruangbin")!.trigger("click");
    await vi.waitFor(() => expect(page.text()).toContain("Too many requests — try again in a minute"));
    expect(currentQuery()).toEqual(SEEDS_QUERY);
  });

  it("shows the records first and fills in previews that weren't cached", async () => {
    const page = await open(SLOW);
    await vi.waitFor(() => expect(recordNames(page)).toEqual(["Pond", "MGMT"]));
    await vi.waitFor(() => expect(button(page, "Play preview of Pond Hit")).toBeDefined());
    // One request for the page, not one per record: requests that arrive together make Vercel
    // start new instances, which took about 2 s right after a deploy
    expect(previewRequests).toEqual([["Pond", "MGMT"]]);
  });

  // Every uncached record costs a MusicBrainz request (one a second, shared on Vercel), so only the
  // records near the one on screen are asked for, and the next as the visitor moves on
  it("asks only for the previews near the record on screen, then the next as the visitor moves on", async () => {
    const page = await open(DEEP);
    await vi.waitFor(() => expect(button(page, "Play preview of Pond Hit")).toBeDefined());
    expect(previewRequests).toEqual([["Pond", "MGMT", "Khruangbin"]]);

    await button(page, "Next record")!.trigger("click");

    await vi.waitFor(() => expect(previewRequests).toEqual([["Pond", "MGMT", "Khruangbin"], ["Nowhere"]]));
  });

  it("keeps Retry working while the rest of the page's previews are still on their way", async () => {
    failures = { Pond: 1 };
    const release = holdPreviews("after-first");
    const page = await open(SLOW);
    await vi.waitFor(() => expect(page.text()).toContain("Preview failed to load"));

    await page.findAll("button").find((b) => b.text() === "Retry")!.trigger("click");

    await vi.waitFor(() => expect(button(page, "Play preview of Pond Hit")).toBeDefined());
    expect(previewRequests).toEqual([["Pond", "MGMT"], ["Pond"]]);
    release();
  });

  // One tap instead of one per card, in one request
  it("retries every failed preview of the page together, the tapped one first", async () => {
    failures = { Pond: 1, MGMT: 1 };
    const page = await open(SLOW);
    await vi.waitFor(() => expect(page.text()).toContain("Preview failed to load"));

    await page.findAll("button").find((b) => b.text() === "Retry")!.trigger("click");

    await vi.waitFor(() => expect(previewRequests).toEqual([["Pond", "MGMT"], ["Pond", "MGMT"]]));
    await vi.waitFor(() => expect(button(page, "Play preview of Pond Hit")).toBeDefined());
  });

  it("offers a retry for previews the stream never sent", async () => {
    previewDrop = true;
    const page = await open(SLOW);
    await vi.waitFor(() => expect(button(page, "Play preview of Pond Hit")).toBeDefined());

    await button(page, "Next record")!.trigger("click");

    await vi.waitFor(() => expect(page.text()).toContain("Preview failed to load"));
  });

  it("retries only the preview that failed", async () => {
    failures = { Pond: 1 };
    const page = await open(SLOW);
    await vi.waitFor(() => expect(page.text()).toContain("Preview failed to load"));

    await page.findAll("button").find((b) => b.text() === "Retry")!.trigger("click");

    await vi.waitFor(() => expect(button(page, "Play preview of Pond Hit")).toBeDefined());
    // The retry asks for that record alone
    expect(previewRequests).toEqual([["Pond", "MGMT"], ["Pond"]]);
    expect(requests).toHaveLength(1);
  });

  // Two requests at once right after a deploy can make Vercel start a new instance (about 2 s);
  // the preview on screen matters more than its reason, so it goes alone
  it("asks for reasons only once the first missing preview has arrived", async () => {
    const release = holdPreviews("before");
    const page = await open(SLOW);
    await vi.waitFor(() => expect(previewRequests).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(reasonRequests).toEqual([]);

    release();

    await vi.waitFor(() => expect(button(page, "Play preview of Pond Hit")).toBeDefined());
    await vi.waitFor(() => expect(reasonRequests).toHaveLength(1));
  });

  it("asks for reasons with the same query once the records are shown", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(page.text()).toContain("Same hazy, groove-first guitar."));
    expect(reasonRequests).toEqual([{ seeds: ["Tame Impala", "Kokoroko"], exclude: [] }]);
  });

  it("falls back to where a record came from when it has no reason", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(page.text()).toContain("Same hazy, groove-first guitar."));
    await button(page, "Next record")!.trigger("click");
    await vi.waitFor(() => expect(page.get('[data-testid="record-reason"]').text()).toBe("Similar to Tame Impala"));
  });

  it("asks for an explored level's reasons with that level's query", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));
    await button(page, "Explore artists like Khruangbin")!.trigger("click");
    await vi.waitFor(() => expect(reasonRequests).toHaveLength(2));
    expect(reasonRequests[1]).toEqual(requests[1]);
  });

describe("reasons", () => {
  const reasonLine = (page: Page) => page.get('[data-testid="record-reason"]');

  it("asks for the record on screen first", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(reasonLine(page).text()).toContain("Same hazy, groove-first guitar."));
    expect(reasonFirst).toEqual(["Khruangbin"]);
  });

  it("offers a retry for records the stream didn't reach, then asks again for those", async () => {
    reasonsMode = "fail";
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(reasonLine(page).text()).toContain("Same hazy, groove-first guitar."));
    await button(page, "Next record")!.trigger("click");
    await vi.waitFor(() => expect(reasonLine(page).text()).toContain("Couldn't find the words"));

    reasonsMode = "ok";
    await reasonLine(page).get("button").trigger("click");

    await vi.waitFor(() => expect(reasonLine(page).text()).toBe("Similar to Tame Impala"));
    expect(reasonFirst).toEqual(["Khruangbin", "Nowhere"]);
  });

  it("says the AI is resting once the day's calls are used up", async () => {
    reasonsMode = "limit";
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(reasonLine(page).text()).toBe("Similar to Tame Impala · AI's resting today"));
  });
});

describe("popularity setting", () => {
  const setting = (page: Page, value: string) => page.get(`input[name="popularity"][value="${value}"]`);
  const checked = (page: Page) =>
    page.findAll('input[name="popularity"]').find((input) => (input.element as HTMLInputElement).checked)?.attributes("value");

  it("starts in the middle and asks for the plain ranking", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));

    expect(checked(page)).toBe("balanced");
    expect(popularityRequests).toEqual([null]);
  });

  it("re-ranks when a setting is chosen, and keeps it in the URL", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));

    await setting(page, "obscure").setValue(true);

    await vi.waitFor(() => expect(popularityRequests).toEqual([null, "obscure"]));
    expect(currentQuery()).toEqual({ ...SEEDS_QUERY, popularity: "obscure" });
    expect(checked(page)).toBe("obscure");
  });

  it("opens a shared link with its setting", async () => {
    const page = await open(`${SEEDS}&popularity=mainstream`);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));

    expect(checked(page)).toBe("mainstream");
    expect(popularityRequests).toEqual(["mainstream"]);
  });

  it("carries the setting into Explore, the breadcrumb, reasons and the Taste Check link", async () => {
    const page = await open(`${SEEDS}&popularity=obscure`);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));
    const tasteCheck = page.findAll("a").find((a) => a.text().includes("Fit your taste?"))!;
    expect(tasteCheck.attributes("href")).toBe(`/taste-check?${SEEDS_HREF}&popularity=obscure`);

    await button(page, "Explore artists like Khruangbin")!.trigger("click");

    await vi.waitFor(() => expect(heading(page)).toBe("More like Khruangbin"));
    expect(currentQuery()).toEqual({ ...SEEDS_QUERY, explore: ["Khruangbin"], exploreMbid: [m("Khruangbin")], popularity: "obscure" });
    expect(popularityRequests).toEqual(["obscure", "obscure"]);
    expect(crumbLink(page, "Tame Impala + Kokoroko").attributes("href")).toBe(
      `/recommendations?${SEEDS_HREF}&popularity=obscure`,
    );
    await vi.waitFor(() => expect(reasonPopularity).toEqual(["obscure", "obscure"]));
  });

  it("marks the list busy while a new setting loads", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));
    let release = () => {};
    gate = new Promise((resolve) => (release = resolve));

    await setting(page, "obscure").setValue(true);

    await vi.waitFor(() => expect(page.get("section[aria-busy]").attributes("aria-busy")).toBe("true"));
    expect(page.get("fieldset").attributes("aria-busy")).toBe("true");
    release();
    await vi.waitFor(() => expect(page.get("section[aria-busy]").attributes("aria-busy")).toBe("false"));
  });

  it("goes back to the plain ranking without refetching it", async () => {
    const page = await open(SEEDS);
    await vi.waitFor(() => expect(recordNames(page)).toHaveLength(2));
    await setting(page, "mainstream").setValue(true);
    await vi.waitFor(() => expect(popularityRequests).toHaveLength(2));

    await setting(page, "balanced").setValue(true);

    await vi.waitFor(() => expect(currentQuery()).toEqual(SEEDS_QUERY));
    expect(popularityRequests).toHaveLength(2);
  });
});
});
