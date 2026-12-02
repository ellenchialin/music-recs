import { addArtist, previewPlayedTo } from "../helpers/browser";
import { expect, test } from "./fixtures";
import { RADIOHEAD } from "./outside-world";

test("picks an artist, gets recommendations and hears a preview", async ({ page }) => {
  // The real type-ahead would call MusicBrainz; SeedInput's component tests cover it. Enter takes
  // the top suggestion, which carries the MBID the recommendations are fetched by
  await page.route("**/api/artists/search**", (route) =>
    route.fulfill({ json: [{ ...RADIOHEAD, disambiguation: "UK rock band", listeners: null }] }),
  );

  await page.goto("/");
  await addArtist(page, "Radiohead");
  await page.getByRole("button", { name: "Recommend" }).click();

  await expect(page).toHaveURL(`/recommendations?seed=Radiohead&mbid=${RADIOHEAD.mbid}`);
  await expect(page.getByRole("heading", { name: "Recommended for you" })).toBeVisible();
  await expect(page.getByRole("group", { name: /^1 of 10: / })).toBeVisible();
  await expect(page.getByText("Similar to Radiohead")).toBeVisible();

  await page.getByRole("button", { name: /^Play preview of / }).click();

  await expect(page.getByRole("button", { name: /^Pause preview of / })).toBeVisible();
  await expect.poll(() => previewPlayedTo(page)).toBeGreaterThan(0);
});
