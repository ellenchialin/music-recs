import { waitForHydration } from "../helpers/browser";
import { expect, test } from "./fixtures";
import { RADIOHEAD } from "./outside-world";

// A new browser is a new visitor, so the collection starts empty
test("saves a record, finds it on the saved songs page after a reload, and removes it", async ({ page }) => {
  await page.goto(`/recommendations?seed=Radiohead&mbid=${RADIOHEAD.mbid}`);
  await waitForHydration(page);
  const save = page.getByRole("button", { name: /^Save / });
  const song = (await save.getAttribute("aria-label"))!.replace(/^Save /, "");
  const title = song.slice(0, song.lastIndexOf(" by "));

  await save.click();

  await expect(save).toHaveAttribute("aria-pressed", "true");
  // The click focuses the button, whose focus ring is for keyboards only. When the heart icon took
  // focus instead, the browser drew its own blue ring around it
  await expect(save).toBeFocused();
  const outline = () => save.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(await outline()).toBe("none");
  // From the keyboard, the same button shows its ring
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(save).toBeFocused();
  expect(await outline()).toBe("solid");
  await page.getByRole("link", { name: "Saved (1) →" }).click();

  await expect(page).toHaveURL("/collection");
  await expect(page.getByRole("heading", { level: 1, name: "Saved songs" })).toBeVisible();
  // The server keeps it (by the visitor cookie), not the page
  await page.reload();
  await waitForHydration(page);
  const saved = page.getByTestId("saved");
  await expect(saved.getByRole("heading", { level: 2, name: title })).toBeVisible();
  await expect(saved).toContainText("1 of 20");

  await page.getByRole("button", { name: `Remove ${song}` }).click();

  await expect(saved).toContainText("Nothing saved yet");
  await page.reload();
  await expect(page.getByTestId("saved")).toContainText("Nothing saved yet");
});
