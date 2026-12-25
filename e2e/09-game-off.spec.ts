// Runs only when the test server was started with FIELDBOOK=0 (playwright.config.ts leaves this file out otherwise):
//   FIELDBOOK=0 npx playwright test e2e/00-entry-home.spec.ts e2e/01-core.spec.ts e2e/03-community.spec.ts e2e/09-game-off.spec.ts --project=chromium
// It proves the switch is really off in that run, so the other specs passing means "care works without the game".
// With the game off the app is the care tool alone: the Collection tab says so, Home has no tray, invitation or
// stamps, a guest is offered no game, and care logging, requests and private reports work as they always have.
import { mkdirSync } from "node:fs";
import { expect, guestSession, homeReady, mainNav, NAV, openCat, selectCat, session, signIn, test, writeEvidence, waitForApp } from "./helpers";

const GAME_PARTS = ["collection-tray", "continue-collection", "start-collection", "meet-invite", "stamp-toast", "fieldbook-card", "fieldbook-album", "yishun-together", "guest-together"];

test("game off: no card, stamp, weekly list or request screen anywhere, and a first sighting still saves", async ({ page }) => {
  // (The title is kept from before the redesign; the release checklist refers to this file. "Request screen" meant
  // the game's own request step: ordinary requests are care work and are checked to WORK in the next test.)
  test.setTimeout(180_000);
  await signIn(page, "Ben");
  await page.goto("/me");
  await expect(page.getByRole("heading", { name: "How Ranew helps" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Fieldbook/ })).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(/Fieldbook|keepsake/i);
  // Profile says the collection is off, and offers no switch for something that is not there
  await expect(page.getByTestId("profile-game-off")).toHaveText("The collection is switched off for Yishun. Care logs, requests and reports work exactly as before.");
  await expect(page.getByTestId("profile-game")).toHaveCount(0);
  await expect(page.getByTestId("fieldbook-hide")).toHaveCount(0);

  // the tab is still there (five tabs, always the same five) and says plainly that it is off
  expect((await mainNav(page).getByRole("link").allInnerTexts()).map((t) => t.trim())).toEqual([...NAV]);
  await mainNav(page).getByRole("link", { name: "Collection" }).click();
  await expect(page).toHaveURL(/\/collection$/);
  await expect(page.getByRole("heading", { level: 1, name: "Collection" })).toBeVisible();
  await expect(page.locator("main")).toContainText("The collection is switched off for Yishun.");
  await expect(page.locator("main")).toContainText("Care logs, requests and reports work exactly as they always have.");
  for (const id of GAME_PARTS) await expect(page.getByTestId(id), id).toHaveCount(0);
  await expect(page.getByTestId("fieldbook-hide")).toHaveCount(0); // nothing personal to hide when it is off for everyone
  await expect(page.getByRole("link", { name: "All cats in Yishun" })).toHaveAttribute("href", "/cats");
  await expect(page.getByRole("link", { name: "See requests" })).toHaveAttribute("href", "/tasks");
  // the old address lands on the same message
  await page.goto("/me/fieldbook");
  await expect(page).toHaveURL(/\/collection$/);
  await expect(page.locator("main")).toContainText("The collection is switched off for Yishun.");

  // Home: the plain care summary where the tray would be; no invitation, no cards, no stamps on pins
  await page.goto("/");
  await homeReady(page);
  for (const id of GAME_PARTS) await expect(page.getByTestId(id), id).toHaveCount(0);
  await expect(page.locator('[data-met="1"]')).toHaveCount(0);
  await expect(page.getByTestId("needs-help-line")).toHaveText(/cats? needs? a check|No cats need a check/);
  await expect(page.getByTestId("needs-help-filter")).toBeVisible();
  await expect(page.getByTestId("home-report")).toBeVisible();

  // Ben has never logged a sighting of Kaya in this fresh database: with the game on this would stamp a card
  const id = await openCat(page, "Kaya");
  await expect(page.getByTestId("fieldbook-link")).toHaveCount(0); // the profile does not point at a card
  // a card address shows no card and no way to earn one
  await page.goto(`/collection/${id}`);
  await expect(page.getByTestId("fieldbook-card")).toHaveCount(0);
  await expect(page.getByTestId("fieldbook-nocard")).toHaveCount(0);
  await expect(page.locator("main")).toContainText("The collection is switched off for Yishun.");
  await page.goto(`/cats/${id}/log`);
  await page.getByRole("button", { name: "Seen", exact: true }).click();
  await page.getByTestId("save-log").click();
  await expect(page).toHaveURL(new RegExp(`/cats/${id}\\?saved=`));
  await expect(page.getByTestId("stamp-toast")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Ben saw/ }).first()).toBeVisible(); // the care record itself is there
  // the same from the map's sheet (the two-tap path): saved, with Undo, and no celebration
  await page.goto("/");
  await homeReady(page);
  await selectCat(page, "Pepper");
  const sheet = page.getByTestId("cat-sheet");
  await sheet.getByRole("button", { name: "Sighting", exact: true }).click();
  await sheet.getByTestId("quick-save").click();
  await expect(page.getByTestId("saved-bar")).toContainText("Pepper seen");
  await expect(page.getByTestId("stamp-toast")).toHaveCount(0);
  await expect(page.getByTestId("marker-Pepper")).not.toHaveAttribute("data-met", "1");
  // Scan still helps find a cat and save a sighting; it ends on the plain confirmation, never on a reveal
  await page.goto("/scan");
  await page.getByTestId("identify-search").fill("gin");
  await page.getByTestId("manual-Ginger").click();
  await page.getByTestId("confirm-sighting").click();
  await expect(page.getByTestId("identify-done")).toContainText("Sighting of Ginger saved.");
  await expect(page).toHaveURL(/\/scan$/);
  await expect(page.getByTestId("reveal")).toHaveCount(0);
  mkdirSync("docs/evidence/release/fieldbook", { recursive: true });
  writeEvidence("docs/evidence/release/fieldbook/game-off-run.json", JSON.stringify({
    what: "Browser run with FIELDBOOK=0 on the test server: this check confirms the game was off; the entry, Home, core and community specs ran in the same run.",
    confirmedOff: true, firstSightingSaved: true, stampShown: false,
  }, null, 2) + "\n");
});

test("game off: requests, their review and private reports still work between two people", async ({ browser }) => {
  test.setTimeout(240_000);
  const aisha = await session(browser, "Aisha");
  const mei = await session(browser, "Mei");
  // Community: requests, photos and recent care are there; the weekly list (part of the game) is not
  await aisha.page.goto("/community");
  await expect(aisha.page.getByRole("heading", { level: 1, name: "Community" })).toBeVisible();
  await expect(aisha.page.getByTestId("yishun-together")).toHaveCount(0);
  await expect(aisha.page.getByTestId("community-photos")).toBeVisible();
  await expect(aisha.page.getByTestId("community-activity")).toBeVisible();
  await aisha.page.getByTestId("community-requests").click();
  await expect(aisha.page).toHaveURL(/\/tasks$/);
  // a request is picked up, answered, and confirmed by a different person, exactly as with the game on
  const title = "Check Kaya's ear tip in recent photos";
  await aisha.page.getByTestId("task-row").filter({ hasText: title }).first().click();
  await aisha.page.waitForURL(/\/tasks\/[0-9a-f-]{36}/);
  await aisha.page.getByTestId("task-claim").click();
  await expect(aisha.page.getByTestId("task-status")).toHaveText("In hand");
  await aisha.page.locator("#task-answer").fill("No ear tip is visible in any of the approved photos.");
  await aisha.page.getByTestId("task-submit").click();
  await expect(aisha.page.getByTestId("task-status")).toHaveText("Waiting for review");
  await expect(aisha.page.getByTestId("review-approve")).toHaveCount(0); // never her own
  const requestUrl = aisha.page.url();
  await mei.page.goto("/tasks/review");
  const item = mei.page.getByTestId("review-item").filter({ hasText: title });
  await expect(item).toContainText("Aisha");
  await item.getByTestId("review-approve").click();
  await expect(mei.page.getByTestId("review-approved")).toContainText(title);
  await aisha.page.goto(requestUrl);
  await expect(aisha.page.getByTestId("task-confirmed")).toContainText("Mei confirmed your answer.");
  // the confirmation is care work done; it shows no card, here or anywhere
  await aisha.page.goto("/collection");
  await expect(aisha.page.locator("main")).toContainText("The collection is switched off for Yishun.");
  await expect(aisha.page.getByTestId("fieldbook-card")).toHaveCount(0);
  await aisha.page.goto("/");
  await homeReady(aisha.page);
  for (const id of GAME_PARTS) await expect(aisha.page.getByTestId(id), id).toHaveCount(0);

  // a private report: one tap from Home, sent, visible to its sender and to moderators only
  await aisha.page.getByTestId("home-report").click();
  await expect(aisha.page).toHaveURL(/\/report/);
  await aisha.page.locator("#report-cat").selectOption({ label: "Pepper" });
  await aisha.page.locator("#report-text").fill("Pepper is limping on the back left leg this evening.");
  await expect(aisha.page.getByTestId("report-send")).toBeEnabled();
  await aisha.page.getByTestId("report-send").click();
  await expect(aisha.page).toHaveURL(/\/me\/reports\/[0-9a-f-]{36}\?sent=1/);
  await expect(aisha.page.getByTestId("report-receipt")).toContainText("Reference");
  const reportId = new URL(aisha.page.url()).pathname.split("/").pop()!;
  await mei.page.goto(`/moderation/reports/${reportId}`);
  await expect(mei.page.getByTestId("mod-report-text")).toContainText("limping on the back left leg");
  // and nobody else can open it
  const ben = await session(browser, "Ben");
  await ben.page.goto(`/me/reports/${reportId}`);
  await expect(ben.page.locator("main")).not.toContainText("limping");
  await ben.context.close();
  await aisha.context.close();
  await mei.context.close();
});

test("game off: a guest is offered no game, and the demo's care practice still works", async ({ browser }) => {
  // the entry screen makes no promise of a game it cannot keep
  const blank = await browser.newContext();
  const entry = waitForApp(await blank.newPage());
  await entry.goto("/sign-in");
  await expect(entry.getByRole("heading", { name: "Welcome!" })).toBeVisible();
  await expect(entry.getByTestId("play-as-guest")).toBeVisible();
  await blank.close();

  const g = await guestSession(browser);
  await homeReady(g.page);
  await expect(g.page.getByTestId("home-mode")).toHaveText("Guest · fictional demo");
  for (const id of GAME_PARTS) await expect(g.page.getByTestId(id), id).toHaveCount(0);
  await expect(g.page.getByTestId("needs-help-line")).toBeVisible();
  // the scripted encounter is part of the game: its address gives a guest no card
  const ginger = await openCat(g.page, "Ginger");
  await g.page.goto(`/scan?meet=${ginger}`);
  if (await g.page.getByTestId("identify-yes").count()) {
    await g.page.getByTestId("identify-yes").click();
    await g.page.getByTestId("confirm-sighting").click();
    await expect(g.page.getByTestId("reveal")).toHaveCount(0);
    await expect(g.page).not.toHaveURL(/from=stamp/);
  }
  await g.page.goto(`/collection/${ginger}`);
  await expect(g.page.getByTestId("fieldbook-card")).toHaveCount(0);
  await g.page.goto(`/collection/${ginger}/help`);
  await expect(g.page.getByTestId("guest-task")).toHaveCount(0);
  await g.page.goto("/collection");
  await expect(g.page.locator("main")).toContainText("The collection is switched off for Yishun.");
  await expect(g.page.getByTestId("fieldbook-card")).toHaveCount(0);
  await expect(g.page.getByTestId("fieldbook-empty")).toHaveCount(0);
  await g.page.goto("/community");
  await expect(g.page.getByTestId("guest-together")).toHaveCount(0);
  await g.page.goto("/me");
  await expect(g.page.getByTestId("profile-guest")).toBeVisible();
  // a practice sighting on the map still saves in the guest's sandbox, without a stamp
  await g.page.goto("/");
  await homeReady(g.page);
  await selectCat(g.page, "Kopi");
  await g.page.getByTestId("cat-sheet").getByRole("button", { name: "Sighting", exact: true }).click();
  await g.page.getByTestId("cat-sheet").getByTestId("quick-save").click();
  await expect(g.page.getByTestId("saved-bar")).toContainText("Kopi seen");
  await expect(g.page.getByTestId("stamp-toast")).toHaveCount(0);
  await expect(g.page.locator('[data-met="1"]')).toHaveCount(0);
  await g.context.close();
});
