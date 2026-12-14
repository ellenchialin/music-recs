import { waitForHydration } from "../helpers/browser";
import { expect, test } from "./fixtures";

// Tailwind 4's focus:outline-none sets the outline style to none, and focus-visible:outline-3
// doesn't set it back, so rings meant for keyboards never showed. Checked in a real browser
// because happy-dom doesn't compute styles
test("a focused text box shows its ink ring", async ({ page }) => {
  await page.goto("/");
  await waitForHydration(page);

  await page.getByRole("combobox").focus();

  await expect.poll(() => page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe("solid");
});
