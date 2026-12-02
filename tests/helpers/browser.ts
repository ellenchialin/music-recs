import { expect, type BrowserContext, type Page } from "@playwright/test";

// Browser-side helpers shared by the E2E tests (fake outside world) and the smoke test (live site)

declare global {
  interface Window {
    // Furthest point any preview has played to, in seconds
    previewPlayedTo?: number;
  }
}

// The player's <audio> is never added to the page, so record its progress from the prototype
export async function recordPreviewProgress(context: BrowserContext) {
  await context.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    // The page reuses one element, so listen only once per element
    const watched = new WeakSet<HTMLMediaElement>();
    HTMLMediaElement.prototype.play = function () {
      if (!watched.has(this)) {
        watched.add(this);
        this.addEventListener("timeupdate", () => {
          window.previewPlayedTo = Math.max(window.previewPlayedTo ?? 0, this.currentTime);
        });
      }
      return play.call(this);
    };
  });
}

export function previewPlayedTo(page: Page) {
  return page.evaluate(() => window.previewPlayedTo ?? 0);
}

// Typing before Vue has hydrated the page is lost, so wait for it. Enter then waits for the
// type-ahead search and takes its top suggestion: against the live site that is a real
// MusicBrainz search, which can take a few seconds (and a retry after a 503)
export async function addArtist(page: Page, name: string) {
  await waitForHydration(page);
  const input = page.getByRole("combobox", { name: "Add an artist you love" });
  await input.fill(name);
  await input.press("Enter");
  await expect(page.getByRole("button", { name: `Remove ${name}` })).toBeVisible({ timeout: 15_000 });
}

// Server-rendered buttons show up before Vue attaches their handlers, and a click in between is
// lost. Nuxt flips isHydrating once the whole page, async parts included, has hydrated
export async function waitForHydration(page: Page) {
  await page.waitForFunction(() => {
    const root = document.querySelector("#__nuxt") as (Element & { __vue_app__?: { $nuxt?: { isHydrating?: boolean } } }) | null;
    return root?.__vue_app__?.$nuxt?.isHydrating === false;
  });
}
