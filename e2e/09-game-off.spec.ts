// Runs only when the test server was started with FIELDBOOK=0 (playwright.config.ts leaves this file out otherwise):
//   FIELDBOOK=0 npx playwright test e2e/00-entry-home.spec.ts e2e/01-core.spec.ts e2e/03-community.spec.ts e2e/09-game-off.spec.ts --project=chromium
// It proves the switch is really off in that run, so the other specs passing means "care works without the game".
import { writeFileSync } from "node:fs";
import { expect, openCat, signIn, test } from "./helpers";

test("game off: no card, stamp, weekly list or request screen anywhere, and a first sighting still saves", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, "Ben");
  await page.goto("/me");
  await expect(page.getByRole("heading", { name: "How Ranew helps" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Fieldbook/ })).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(/Fieldbook|keepsake/i);
  await page.goto("/me/fieldbook");
  await expect(page.locator("main")).toContainText("Fieldbook is switched off");
  await expect(page.getByTestId("fieldbook-card")).toHaveCount(0);
  await expect(page.getByTestId("yishun-together")).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByTestId("home")).toBeVisible();
  await expect(page.getByTestId("yishun-together")).toHaveCount(0);

  // Ben has never logged a sighting of Kaya in this fresh database: with the game on this would stamp a card
  const id = await openCat(page, "Kaya");
  await page.goto(`/cats/${id}/log`);
  await page.getByRole("button", { name: "Seen", exact: true }).click();
  await page.getByTestId("save-log").click();
  await expect(page).toHaveURL(new RegExp(`/cats/${id}\\?saved=`));
  await expect(page.getByTestId("stamp-toast")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Ben saw/ }).first()).toBeVisible(); // the care record itself is there
  writeFileSync("docs/evidence/release/fieldbook/game-off-run.json", JSON.stringify({
    what: "Browser run with FIELDBOOK=0 on the test server: this check confirms the game was off; the entry, Home, core and community specs ran in the same run.",
    confirmedOff: true, firstSightingSaved: true, stampShown: false,
  }, null, 2) + "\n");
});
