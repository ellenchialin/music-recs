import postgres from "postgres";
import { waitForHydration } from "../helpers/browser";
import { expect, test } from "./fixtures";
import { E2E_DATABASE_URL, RADIOHEAD } from "./outside-world";

// A phone has no hover, so the reason a full collection's heart can't save opens on a tap.
// tap() sends real touch events, unlike a click
test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

const sql = postgres(E2E_DATABASE_URL, { max: 1, onnotice: () => {} });
test.afterAll(async () => {
  await sql.end();
});

test("on a phone, a full collection's heart says why on a tap and links to the saved songs", async ({ page }) => {
  const recommendations = `/recommendations?seed=Radiohead&mbid=${RADIOHEAD.mbid}`;
  await page.goto(recommendations);
  await waitForHydration(page);
  const heart = page.getByRole("button", { name: /^Save / });
  const label = (await heart.getAttribute("aria-label"))!;
  const shown = label.slice(label.lastIndexOf(" by ") + 4);

  // Fill the collection with 20 other artists' songs, as this visitor (page.request shares the cookie)
  const others = await sql<{ mbid: string }[]>`
    select s.artist_mbid as mbid from mb_artist_songs s join mb_artists a on a.mbid = s.artist_mbid
    where s.itunes_id is not null and s.title is not null and a.name <> ${shown} order by s.artist_mbid limit 20`;
  expect(others, "the E2E seed should cache songs for 20 artists besides the one shown").toHaveLength(20);
  for (const { mbid } of others) expect((await page.request.put(`/api/collection/songs/${mbid}`)).status()).toBe(200);

  await page.reload();
  await waitForHydration(page);
  await expect(heart).toHaveAttribute("aria-disabled", "true");
  const tip = page.getByTestId("full-tip");
  // Playwright waits for an aria-disabled element to become enabled before tapping it, which this
  // one won't: force skips that wait, and the tap is still a real touch
  const tapHeart = () => heart.tap({ force: true });

  await tapHeart();
  await expect(tip).toContainText("Your collection is full");
  await expect(heart).toHaveAttribute("aria-pressed", "false");
  // Opens over the cover, inside the screen
  const box = (await tip.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);

  await tapHeart();
  await expect(tip).toBeHidden();
  await tapHeart();
  await page.getByRole("heading", { level: 1 }).tap();
  await expect(tip).toBeHidden();

  await tapHeart();
  await tip.getByRole("link", { name: "See it" }).tap();
  await expect(page).toHaveURL("/collection");
  await expect(page.getByText("20 of 20")).toBeVisible();
});
