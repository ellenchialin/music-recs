import { mountSuspended } from "@nuxt/test-utils/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import SaveHeart from "./SaveHeart.vue";

const mounted: { unmount: () => void }[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

async function mountHeart(props: { saved?: boolean; full?: boolean }) {
  const wrapper = await mountSuspended(SaveHeart, { props: { saved: false, label: "Hit by Khruangbin", ...props }, attachTo: document.body });
  mounted.push(wrapper);
  return wrapper;
}
const heart = (wrapper: Awaited<ReturnType<typeof mountHeart>>) => wrapper.get('[data-testid="save"]');
const tip = (wrapper: Awaited<ReturnType<typeof mountHeart>>) => wrapper.find('[data-testid="full-tip"]');

describe("SaveHeart", () => {
  it("saves on click while there is room", async () => {
    const wrapper = await mountHeart({});
    expect(heart(wrapper).attributes("aria-disabled")).toBeUndefined();
    await heart(wrapper).trigger("click");
    expect(wrapper.emitted("toggle")).toHaveLength(1);
    expect(tip(wrapper).exists()).toBe(false);
  });

  // aria-disabled, not disabled: a disabled button takes no hover, focus or tap, so the reason
  // it can't save could never be shown, least of all on a phone
  describe("with a full collection", () => {
    it("is disabled, says why to a screen reader, and saves nothing", async () => {
      const wrapper = await mountHeart({ full: true });
      expect(heart(wrapper).attributes("aria-disabled")).toBe("true");
      const described = heart(wrapper).attributes("aria-describedby")!;
      expect(document.getElementById(described)?.textContent).toBe("Your collection is full");

      await heart(wrapper).trigger("click");

      expect(wrapper.emitted("toggle")).toBeUndefined();
    });

    it("opens on hover with a link to the saved songs, and stays open over the tip itself", async () => {
      const wrapper = await mountHeart({ full: true });
      const area = wrapper.get('[data-testid="save-area"]');

      await area.trigger("pointerenter", { pointerType: "mouse" });

      expect(tip(wrapper).text()).toContain("Your collection is full");
      expect(tip(wrapper).get("a").attributes("href")).toBe("/collection");
      await area.trigger("pointerleave", { pointerType: "mouse" });
      await vi.waitFor(() => expect(tip(wrapper).exists()).toBe(false));
    });

    // A mouse hovers before it clicks: clicking to ask why must not close what the hover opened
    it("stays open when a mouse clicks the heart it is hovering, and a second click closes it", async () => {
      const wrapper = await mountHeart({ full: true });
      await wrapper.get('[data-testid="save-area"]').trigger("pointerenter", { pointerType: "mouse" });

      await heart(wrapper).trigger("click");
      expect(tip(wrapper).exists()).toBe(true);

      await heart(wrapper).trigger("click");
      await vi.waitFor(() => expect(tip(wrapper).exists()).toBe(false));
    });

    // Touch screens have no hover: their pointerenter comes just before the click, and must not
    // open the tip for the click to close it again
    it("opens and closes with a tap", async () => {
      const wrapper = await mountHeart({ full: true });
      const area = wrapper.get('[data-testid="save-area"]');

      await area.trigger("pointerenter", { pointerType: "touch" });
      await heart(wrapper).trigger("click");
      expect(tip(wrapper).exists()).toBe(true);
      expect(heart(wrapper).attributes("aria-expanded")).toBe("true");

      await heart(wrapper).trigger("click");
      await vi.waitFor(() => expect(tip(wrapper).exists()).toBe(false));
    });

    it("closes with Escape, or a tap anywhere else", async () => {
      const wrapper = await mountHeart({ full: true });
      await heart(wrapper).trigger("click");
      await heart(wrapper).trigger("keydown", { key: "Escape" });
      await vi.waitFor(() => expect(tip(wrapper).exists()).toBe(false));

      await heart(wrapper).trigger("click");
      // A tap elsewhere: pointerdown, then click. onClickOutside ignores a click in the same tick
      // as the one before it, which no finger is fast enough for
      await new Promise((resolve) => setTimeout(resolve, 0));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await vi.waitFor(() => expect(tip(wrapper).exists()).toBe(false));
    });

    it("still removes a song that is saved", async () => {
      const wrapper = await mountHeart({ full: true, saved: true });
      expect(heart(wrapper).attributes("aria-disabled")).toBeUndefined();
      await heart(wrapper).trigger("click");
      expect(wrapper.emitted("toggle")).toHaveLength(1);
    });
  });
});
