import { waitForHydration } from "../helpers/browser";
import { expect, test } from "./fixtures";
import { RADIOHEAD } from "./outside-world";

// Review A1 (2026-12-14): the focused Remove button goes with its row, and focus fell to <body>
test("keyboard: after Remove the focus stays inside the page, not on the body", async ({ page }) => {
  await page.goto(`/recommendations?seed=Radiohead&mbid=${RADIOHEAD.mbid}`);
  await waitForHydration(page);
  const save = page.getByRole("button", { name: /^Save / });
  const song = (await save.getAttribute("aria-label"))!.replace(/^Save /, "");
  // The heart turns at once; wait for the save itself, or leaving the page cancels it
  const saved = page.waitForResponse((r) => r.url().includes("/api/collection/songs/") && r.request().method() === "PUT");
  await save.click();
  expect((await saved).status()).toBe(200);
  await page.goto("/collection");
  await waitForHydration(page);
  const remove = page.getByRole("button", { name: `Remove ${song}` });
  await remove.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("saved")).toContainText("Nothing saved yet");
  const tag = await page.evaluate(() => document.activeElement?.tagName);
  expect(tag, "focus fell back to <body> after the focused button was removed").not.toBe("BODY");
});
