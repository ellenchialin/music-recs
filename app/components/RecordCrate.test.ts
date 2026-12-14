import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError } from "h3";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RecommendationCard } from "~~/shared/types/recommendations";
import RecordCrate from "./RecordCrate.vue";

vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
afterEach(() => usePreviewPlayer().stop());

const card = (artist: string, preview: RecommendationCard["preview"], track: RecommendationCard["track"] = null): RecommendationCard => ({
  artist,
  score: 0.2,
  sources: ["Tame Impala", "Kokoroko"],
  track: track ?? { title: `${artist} Hit`, artworkUrl: `https://art.example/${artist}.jpg` },
  preview,
});

const cards = [
  card("Khruangbin", { status: "available", url: "https://audio.example/khruangbin.m4a" }),
  card("Pond", { status: "unavailable" }, { title: "Paint Me Silver", artworkUrl: null }),
  card("Ezra Collective", { status: "error" }),
];

const mountCrate = () => mountSuspended(RecordCrate, { props: { cards } });
const info = (wrapper: Awaited<ReturnType<typeof mountCrate>>) => wrapper.get('[data-testid="record-info"]');
const button = (wrapper: Awaited<ReturnType<typeof mountCrate>>, label: string) =>
  wrapper.findAll("button").find((b) => b.attributes("aria-label") === label)!;

describe("RecordCrate", () => {
  it("starts on the first record with its info under the cover", async () => {
    const wrapper = await mountCrate();
    expect(info(wrapper).get("h3").text()).toBe("Khruangbin");
    expect(info(wrapper).text()).toContain("Khruangbin Hit");
    expect(info(wrapper).text()).toContain("Similar to Tame Impala and Kokoroko");
    expect(wrapper.text()).toContain("1 / 3");
  });

  it("stacks every cover and labels its position", async () => {
    const wrapper = await mountCrate();
    const slides = wrapper.findAll('[aria-roledescription="slide"]');
    expect(slides.map((s) => s.attributes("aria-label"))).toEqual(["1 of 3: Khruangbin", "2 of 3: Pond", "3 of 3: Ezra Collective"]);
    expect(slides[0]!.attributes("aria-current")).toBe("true");
  });

  // A record that isn't inside its cover shows on its own while covers slide past
  it("keeps each record inside its own cover so they move together", async () => {
    const wrapper = await mountCrate();
    const slides = wrapper.findAll('[aria-roledescription="slide"]');
    expect(slides.every((s) => s.find('[data-testid="sleeve-record"]').exists())).toBe(true);
    expect(wrapper.findAll('[data-testid="sleeve-record"]')).toHaveLength(slides.length);
  });

  it("moves to the next and previous record with the arrow buttons", async () => {
    const wrapper = await mountCrate();
    expect(button(wrapper, "Previous record").attributes("disabled")).toBeDefined();
    await button(wrapper, "Next record").trigger("click");
    expect(info(wrapper).get("h3").text()).toBe("Pond");
    expect(wrapper.text()).toContain("2 / 3");
    await button(wrapper, "Previous record").trigger("click");
    expect(info(wrapper).get("h3").text()).toBe("Khruangbin");
  });

  it("moves with the left and right arrow keys", async () => {
    const wrapper = await mountCrate();
    const region = wrapper.get('[aria-roledescription="carousel"]');
    await region.trigger("keydown", { key: "ArrowRight" });
    await region.trigger("keydown", { key: "ArrowRight" });
    expect(info(wrapper).get("h3").text()).toBe("Ezra Collective");
    await region.trigger("keydown", { key: "ArrowRight" });
    expect(info(wrapper).get("h3").text()).toBe("Ezra Collective");
    expect(button(wrapper, "Next record").attributes("disabled")).toBeDefined();
  });

  it("selects a side record when its cover is clicked", async () => {
    const wrapper = await mountCrate();
    await wrapper.findAll('[aria-roledescription="slide"]')[2]!.trigger("click");
    expect(info(wrapper).get("h3").text()).toBe("Ezra Collective");
  });

  it("plays the selected record's preview with the round play button", async () => {
    const wrapper = await mountCrate();
    const play = button(wrapper, "Play preview of Khruangbin Hit");
    expect(play.classes()).toContain("rounded-full");
    await play.trigger("click");
    expect(usePreviewPlayer().playingUrl.value).toBe("https://audio.example/khruangbin.m4a");
    expect(button(wrapper, "Pause preview of Khruangbin Hit").attributes("aria-pressed")).toBe("true");
  });

  it("offers Apple Music when the selected record has no preview", async () => {
    const wrapper = await mountCrate();
    await button(wrapper, "Next record").trigger("click");
    expect(info(wrapper).text()).toContain("No preview");
    expect(info(wrapper).get("a").attributes("href")).toBe("https://music.apple.com/tw/search?term=Pond%20Paint%20Me%20Silver");
  });

  it("lets the visitor retry when the preview failed to load", async () => {
    const wrapper = await mountCrate();
    await button(wrapper, "Next record").trigger("click");
    await button(wrapper, "Next record").trigger("click");
    expect(info(wrapper).text()).toContain("Preview failed to load");
    await info(wrapper).findAll("button").find((b) => b.text() === "Retry")!.trigger("click");
    expect(wrapper.emitted("retry")).toEqual([[expect.objectContaining({ artist: "Ezra Collective" })]]);
  });

  it("shows where a record came from when it has no reason", async () => {
    const wrapper = await mountSuspended(RecordCrate, { props: { cards: [{ ...cards[0]!, reasonState: { kind: "fallback" as const } }] } });
    expect(wrapper.get('[data-testid="record-reason"]').text()).toBe("Similar to Tame Impala and Kokoroko");
  });

  // Only the final line ever shows: a reason or "Similar to …", never one replaced by the other
  it("says it's finding the words, instead of either line, while the reason is being written", async () => {
    const wrapper = await mountSuspended(RecordCrate, { props: { cards: [{ ...cards[0]!, reasonState: { kind: "pending" as const } }] } });
    const line = wrapper.get('[data-testid="record-reason"]');
    expect(line.text()).toBe("Finding the words…");
    expect(line.text()).not.toContain("Similar to");
  });

  it("says the AI is resting today next to where the record came from", async () => {
    const wrapper = await mountSuspended(RecordCrate, {
      props: { cards: [{ ...cards[0]!, reasonState: { kind: "fallback" as const, note: "limit" as const } }] },
    });
    expect(wrapper.get('[data-testid="record-reason"]').text()).toBe("Similar to Tame Impala and Kokoroko · AI's resting today");
  });

  it("says why a reason is missing and offers to try again", async () => {
    const failed = await mountSuspended(RecordCrate, {
      props: { cards: [{ ...cards[0]!, reasonState: { kind: "failed" as const, why: "failed" as const } }] },
    });
    const line = failed.get('[data-testid="record-reason"]');
    expect(line.text()).toContain("Couldn't find the words");
    expect(line.get("button").text()).toBe("Retry");
    await line.get("button").trigger("click");
    expect(failed.emitted("retry-reasons")).toEqual([[expect.objectContaining({ artist: "Khruangbin" })]]);

    const slow = await mountSuspended(RecordCrate, {
      props: { cards: [{ ...cards[0]!, reasonState: { kind: "failed" as const, why: "timeout" as const } }] },
    });
    expect(slow.get('[data-testid="record-reason"]').text()).toContain("Taking too long");
  });

  it("shows the record's reason, marked as written by AI", async () => {
    const withReason = [{ ...cards[0]!, reasonState: { kind: "ai" as const, text: "Same hazy, groove-first guitar." } }];
    const wrapper = await mountSuspended(RecordCrate, { props: { cards: withReason } });
    const line = wrapper.get('[data-testid="record-reason"]');
    expect(line.get('[data-testid="ai-tag"]').text()).toBe("AI");
    expect(line.text()).toContain("Same hazy, groove-first guitar.");
    expect(line.text()).toContain("AI-written reason");
    // The browser's own title tooltip is slow and unstyled
    expect(line.attributes("title")).toBeUndefined();
  });

  // The line is cut off on narrow screens, so the whole reason and its sources open in a tooltip
  describe("reason tooltip", () => {
    const mountWithReason = () =>
      mountSuspended(RecordCrate, { props: { cards: [{ ...cards[0]!, reasonState: { kind: "ai" as const, text: "Same hazy, groove-first guitar." } }] } });
    const tooltip = (wrapper: Awaited<ReturnType<typeof mountWithReason>>) => wrapper.find('[role="tooltip"]');

    it("opens on hover with the whole reason and where it came from", async () => {
      const wrapper = await mountWithReason();
      await wrapper.get('[data-testid="record-reason"]').trigger("pointerenter", { pointerType: "mouse" });
      expect(tooltip(wrapper).text()).toContain("Same hazy, groove-first guitar.");
      expect(tooltip(wrapper).text()).toContain("Similar to Tame Impala and Kokoroko");
      await wrapper.get('[data-testid="record-reason"]').trigger("pointerleave", { pointerType: "mouse" });
      await vi.waitFor(() => expect(tooltip(wrapper).exists()).toBe(false));
    });

    // Touch screens have no hover
    it("opens and closes with a tap, and closes with Escape", async () => {
      const wrapper = await mountWithReason();
      const trigger = wrapper.get('[data-testid="record-reason"] button');
      await trigger.trigger("click");
      expect(tooltip(wrapper).exists()).toBe(true);
      expect(trigger.attributes("aria-expanded")).toBe("true");
      await trigger.trigger("keydown", { key: "Escape" });
      await vi.waitFor(() => expect(tooltip(wrapper).exists()).toBe(false));
    });

    it("has nothing to open without a reason", async () => {
      const wrapper = await mountSuspended(RecordCrate, { props: { cards: [{ ...cards[0]!, reasonState: { kind: "fallback" as const } }] } });
      expect(wrapper.find('[data-testid="record-reason"] button').exists()).toBe(false);
    });
  });

  // The list arrives before previews; the button waits in place until its preview has loaded
  it("shows a disabled, busy play button while the preview is loading", async () => {
    const wrapper = await mountSuspended(RecordCrate, { props: { cards: [card("Pond", { status: "pending" }, null)] } });
    const loading = button(wrapper, "Loading preview of Pond");
    expect(loading.attributes("disabled")).toBeDefined();
    expect(loading.attributes("aria-busy")).toBe("true");
    expect(button(wrapper, "Play preview of Pond")).toBeUndefined();
  });

  it("explores from the selected record", async () => {
    const wrapper = await mountCrate();
    await button(wrapper, "Next record").trigger("click");
    await button(wrapper, "Explore artists like Pond").trigger("click");
    expect(wrapper.emitted("explore")).toEqual([[expect.objectContaining({ artist: "Pond" })]]);
  });

  it("hides Explore when it cannot go any deeper", async () => {
    const wrapper = await mountSuspended(RecordCrate, { props: { cards, canExplore: false } });
    expect(button(wrapper, "Explore artists like Khruangbin")).toBeUndefined();
    expect(wrapper.text()).not.toContain("Explore from here");
  });

  it("starts on the given record and reports where the visitor moves", async () => {
    const wrapper = await mountSuspended(RecordCrate, { props: { cards, index: 2 } });
    expect(info(wrapper).get("h3").text()).toBe("Ezra Collective");
    await button(wrapper, "Previous record").trigger("click");
    expect(wrapper.emitted("update:index")).toEqual([[1]]);
  });

  it("shows that it is finding more while exploring", async () => {
    const wrapper = await mountSuspended(RecordCrate, { props: { cards, exploring: true } });
    const explore = button(wrapper, "Explore artists like Khruangbin");
    expect(explore.text()).toBe("Finding more…");
    expect(explore.attributes("disabled")).toBeDefined();
  });

  it("puts previous, play and next in one row", async () => {
    const wrapper = await mountCrate();
    const labels = wrapper.get('[data-testid="controls"]').findAll("button").map((b) => b.attributes("aria-label"));
    expect(labels).toEqual(["Previous record", "Play preview of Khruangbin Hit", "Next record"]);
  });

  it("keeps the arrows around the no-preview message", async () => {
    const wrapper = await mountCrate();
    await button(wrapper, "Next record").trigger("click");
    const controls = wrapper.get('[data-testid="controls"]');
    expect(controls.text()).toContain("No preview");
    expect(controls.findAll("button").map((b) => b.attributes("aria-label"))).toEqual(["Previous record", "Next record"]);
  });

  it("shows the position in small text at the very bottom", async () => {
    const wrapper = await mountCrate();
    const position = wrapper.get('[data-testid="position"]');
    expect(position.text()).toBe("1 / 3");
    expect(position.classes()).toContain("text-xs");
    const explore = button(wrapper, "Explore artists like Khruangbin").element;
    expect(explore.compareDocumentPosition(position.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows a notice in place of Explore", async () => {
    const wrapper = await mountSuspended(RecordCrate, { props: { cards, notice: "No new artists here — try another record" } });
    expect(wrapper.text()).toContain("No new artists here — try another record");
    expect(button(wrapper, "Explore artists like Khruangbin")).toBeUndefined();
  });

  describe("covers", () => {
    const itunes = (name: string) => `https://is1-ssl.mzstatic.com/image/thumb/${name}.jpg/600x600bb.jpg`;
    const withArt = [
      card("Khruangbin", { status: "available", url: "https://audio.example/khruangbin.m4a" }, { title: "Maria También", artworkUrl: itunes("khruangbin") }),
      card("Pond", { status: "unavailable" }, { title: "Paint Me Silver", artworkUrl: itunes("pond") }),
    ];
    // Changing an img's src blanks it until the new file arrives, so each size is its own img
    const sizes = (wrapper: Awaited<ReturnType<typeof mountCrate>>, name: string) =>
      wrapper.findAll(`img[src*="/${name}.jpg/"]`).map((img) => img.attributes("src")!.match(/\/(\d+x\d+bb\.\w+)$/)![1]);
    const mountWithArt = () => mountSuspended(RecordCrate, { props: { cards: withArt } });


    // On a slow phone, about 10 full-size JPEG covers loading with the records held up the first
    // preview by ~2 s. A 1×1 cover (about 0.8 KB) stretched underneath fills each slot with its
    // colour while the WebP covers load
    it("fills every cover with its colour and loads it small, and the current one full size", async () => {
      const wrapper = await mountWithArt();
      expect(sizes(wrapper, "khruangbin")).toEqual(["1x1bb.jpg", "300x300bb.webp", "600x600bb.webp"]);
      expect(sizes(wrapper, "pond")).toEqual(["1x1bb.jpg", "300x300bb.webp"]);
    });

    // A cover with a URL used to paint nothing until its image arrived, and nothing at all if it
    // failed: the slot was see-through and the record behind it showed (seen live, 2026-12-02)
    it("keeps the default cover underneath while the cover image loads", async () => {
      const wrapper = await mountWithArt();
      const slide = wrapper.findAll('[aria-roledescription="slide"]')[1]!;
      expect(slide.get('[data-testid="cover-fallback"]').text()).toBe("P");
    });

    it("shows the default cover when the cover image fails to load", async () => {
      const wrapper = await mountWithArt();
      const cover = wrapper.get('img[alt="Album cover for Paint Me Silver by Pond"]');
      expect(cover.classes()).not.toContain("opacity-0");

      await cover.trigger("error");

      expect(cover.classes()).toContain("opacity-0");
    });

    it("moves the full-size cover with the current record", async () => {
      const wrapper = await mountWithArt();
      await button(wrapper, "Next record").trigger("click");
      expect(sizes(wrapper, "khruangbin")).toEqual(["1x1bb.jpg", "300x300bb.webp"]);
      expect(sizes(wrapper, "pond")).toEqual(["1x1bb.jpg", "300x300bb.webp", "600x600bb.webp"]);
    });
  });

  it("names each cover once for screen readers", async () => {
    const wrapper = await mountCrate();
    expect(wrapper.findAll('img[alt="Album cover for Khruangbin Hit by Khruangbin"]')).toHaveLength(1);
  });

  describe("Save", () => {
    const KHRUANGBIN = "00000000-0000-4000-8000-0000000000c1";
    const saveable = [{ ...cards[0]!, mbid: KHRUANGBIN }, cards[1]!, { ...cards[2]!, mbid: "00000000-0000-4000-8000-0000000000c3" }];
    const mountSaveable = () => mountSuspended(RecordCrate, { props: { cards: saveable } });
    const saveButton = (wrapper: Awaited<ReturnType<typeof mountSaveable>>) => wrapper.find('[data-testid="save"]');
    const saved = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        itunesId: i,
        artistMbid: `00000000-0000-4000-8000-${String(900 + i).padStart(12, "0")}`,
        artist: `Artist ${i}`,
        title: `Song ${i}`,
        previewUrl: null,
        artworkUrl: null,
        addedAt: "2026-12-14T10:00:00.000Z",
      }));
    let stop: (() => void)[] = [];
    afterEach(() => {
      stop.forEach((s) => s());
      stop = [];
      // The app's one Pinia outlives each mount: start every test from an unloaded collection
      useCollectionStore().$patch({ songs: [], loaded: false, error: null });
    });
    function serve(songs: ReturnType<typeof saved>, put: () => unknown = () => ({ name: "Saved songs", songs: [...songs, { ...saved(1)[0]!, artistMbid: KHRUANGBIN }], limit: 20 })) {
      stop.push(registerEndpoint("/api/collection", { method: "GET", handler: () => ({ name: "Saved songs", songs, limit: 20 }) }));
      stop.push(registerEndpoint(`/api/collection/songs/${KHRUANGBIN}`, { method: "PUT", handler: put }));
    }

    it("saves the selected record and shows it as saved", async () => {
      serve([]);
      const wrapper = await mountSaveable();
      expect(saveButton(wrapper).attributes("aria-pressed")).toBe("false");
      expect(saveButton(wrapper).attributes("aria-label")).toBe("Save Khruangbin Hit by Khruangbin");

      await saveButton(wrapper).trigger("click");

      expect(saveButton(wrapper).attributes("aria-pressed")).toBe("true");
    });

    // On the cover it reads as "this record"; held by the cover itself, it travels with it
    // instead of hanging still while the covers slide underneath
    it("rides on the selected cover and moves to the next one selected", async () => {
      serve([]);
      const wrapper = await mountSaveable();
      const slides = () => wrapper.findAll('[aria-roledescription="slide"]');
      const hasHeart = (i: number) => slides()[i]!.find('[data-testid="save"]').exists();
      expect(info(wrapper).find('[data-testid="save"]').exists()).toBe(false);
      expect([hasHeart(0), hasHeart(2)]).toEqual([true, false]);

      await slides()[2]!.trigger("click");

      await vi.waitFor(() => expect([hasHeart(0), hasHeart(2)]).toEqual([false, true]));
    });

    it("offers no Save for a record without an artist ID", async () => {
      serve([]);
      const wrapper = await mountSaveable();
      await button(wrapper, "Next record").trigger("click");
      expect(saveButton(wrapper).exists()).toBe(false);
    });

    // The reason sits on the heart itself (SaveHeart.test.ts), not in the line under the record
    it("disables the heart when the collection is full, without asking the server", async () => {
      let puts = 0;
      serve(saved(20), () => {
        puts++;
        return {};
      });
      const wrapper = await mountSaveable();
      await vi.waitFor(() => expect(saveButton(wrapper).attributes("aria-disabled")).toBe("true"));

      await saveButton(wrapper).trigger("click");

      expect(puts).toBe(0);
      expect(saveButton(wrapper).attributes("aria-pressed")).toBe("false");
      expect(wrapper.get('[data-testid="full-tip"]').text()).toContain("Your collection is full");
      expect(info(wrapper).text()).not.toContain("Your collection is full");
    });

    it("goes back to Save and says so when saving fails", async () => {
      serve([], () => {
        throw createError({ statusCode: 500 });
      });
      const wrapper = await mountSaveable();

      await saveButton(wrapper).trigger("click");

      await vi.waitFor(() => expect(info(wrapper).text()).toContain("Couldn't save"));
      expect(saveButton(wrapper).attributes("aria-pressed")).toBe("false");
    });
  });
});
