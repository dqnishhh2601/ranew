// The Collection (the cards that used to live in "Fieldbook") in a real browser, with two signed-in people at once:
// the neighbour who does a request and the moderator who confirms it. Members' cards come only from their own saved
// sighting and from help a different neighbour has confirmed. The guest's fictional game has its own file
// (10-guest-game.spec.ts); here a guest is only checked for what must NOT happen.
//
// The suite is stateful and ordered. This file runs after 00–05, which may already have saved sightings
// (01-core has Chitra see Ginger, 02-ai has Aisha see Mochi), so the first-hello test uses Ben and checks what the
// album says first instead of assuming a clean slate.
import { mkdirSync } from "node:fs";
import { expect, test, guestSession, homeReady, mainNav, openCat, session, signIn, smallTargets } from "./helpers";
import type { Page } from "@playwright/test";

const note = (type: string, description: string) => test.info().annotations.push({ type, description });
const KAYA_REQUEST = "Check Kaya's ear tip in recent photos";
const ANSWER = "No ear tip is visible in any of the approved photos.";

async function openRequest(page: Page, title: string) {
  await page.goto("/tasks");
  await page.getByTestId("task-row").filter({ hasText: title }).first().click();
  await page.waitForURL(/\/tasks\/[0-9a-f-]{36}/);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

/** Open a card from the album, as a person does: bring it to the front if it is not there, then open it. */
async function openCard(page: Page, name: string) {
  await page.goto("/collection");
  const album = page.getByTestId("fieldbook-album");
  const front = album.getByTestId("front-card");
  if (!((await front.getByTestId("fieldbook-card").getAttribute("aria-label")) ?? "").startsWith(`${name}'s card`)) {
    await album.getByTestId(`album-${name}`).click();
    await expect(page).toHaveURL(/\/collection\?card=[0-9a-f-]{36}/);
  }
  await expect(front).toHaveAccessibleName(new RegExp(`^${name}'s card: .+$`)); // the link is named by the card it holds
  await front.click();
  await page.waitForURL(/\/collection\/[0-9a-f-]{36}$/);
  return page.getByTestId("fieldbook-card").first();
}
const kayaCard = (page: Page) => openCard(page, "Kaya");

// Pictures of the real screens for people to review (docs/evidence/release/fieldbook). Fictional data only.
mkdirSync("docs/evidence/release/fieldbook", { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `docs/evidence/release/fieldbook/${name}-390.png`, fullPage: true, animations: "disabled" });

test("the weekly list is a plain sentence with a real list behind it", async ({ page }) => {
  await signIn(page, "Chitra");
  await mainNav(page).getByRole("link", { name: "Collection" }).click();
  await expect(page).toHaveURL(/\/collection$/);
  await expect(page.getByRole("heading", { level: 1, name: "Collection" })).toBeVisible();
  const together = page.getByTestId("yishun-together");
  await expect(together.getByRole("heading", { name: "Yishun together" })).toBeVisible();
  const line = (await together.getByTestId("together-line").innerText()).trim();
  note("together-line", line);
  expect(line).toMatch(/^(\d+ of \d+ requests? on this week's list (is|are) done and checked\.|All \d+ requests on this week's list are done and checked\.|The one request on this week's list is done and checked\.|No requests were open when this week began\..*)$/);
  await expect(together).not.toContainText(/%|left|hurry|streak|points/i);
  // the album itself has nothing to chase either: no totals, no list of cats still to find, no comparison
  await expect(page.locator("main")).not.toContainText(/\d+\s*(\/|of)\s*\d+ (cats|cards)|still to find|complete your|leaderboard|rank/i);
  // the same sentence is on Community, word for word
  await page.goto("/community");
  await expect(page.getByTestId("yishun-together").getByTestId("together-line")).toHaveText(line);
  await page.goto("/collection");
  await together.getByRole("link", { name: "See requests" }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(page.getByRole("heading", { level: 1, name: "Requests" })).toBeVisible();
  await expect(page.getByTestId("task-row").filter({ hasText: KAYA_REQUEST })).toBeVisible();
  // members do not get moderator tools
  await expect(page.getByTestId("task-new-link")).toHaveCount(0);
  await expect(page.getByTestId("task-review-link")).toHaveCount(0);
  await page.goto("/tasks/review");
  await expect(page).toHaveURL(/\/me\?denied=moderation/);
});

test("two people: Aisha does a request, only a different person can confirm it, and her card is completed", async ({ browser }) => {
  test.setTimeout(240_000);
  const aisha = await session(browser, "Aisha");
  const mei = await session(browser, "Mei");

  // Before: two confirmed days from the seeded history. The card says Introduced unless an earlier spec had
  // Aisha save a sighting of Kaya herself, in which case it rightly says Met; either way it is a Helping Hand.
  let card = await kayaCard(aisha.page);
  const kayaId = aisha.page.url().match(/collection\/([0-9a-f-]{36})/)![1];
  await expect(card).toHaveAttribute("data-stage", "helping");
  const base = await card.getAttribute("data-base");
  note("kaya-card-base", String(base));
  await expect(aisha.page.getByRole("heading", { level: 1 })).toHaveText(base === "met" ? "Helping Hand" : "Helping Hand · Introduced");
  await expect(aisha.page.getByTestId("fieldbook-why")).toBeVisible();
  await expect(aisha.page.locator("main")).toContainText("Confirmed help on 2 different days so far.");
  await expect(aisha.page.getByTestId("fieldbook-history").locator('[data-kind="task_approved"][data-counted="true"]')).toHaveCount(2);
  await expect(aisha.page.getByTestId("guest-progress")).toHaveCount(0); // the three-task demo story is the guest's, never a member's
  await shot(aisha.page, "card-helping-hand");

  // "Help Kaya" on the album leads to the real requests about Kaya, listed on her card.
  await aisha.page.goto(`/collection?card=${kayaId}`);
  await expect(aisha.page.getByTestId("fieldbook-chapter")).toHaveText(base === "met" ? "Helping Hand" : "Helping Hand · Introduced");
  await aisha.page.getByTestId("help-cat").click();
  await expect(aisha.page).toHaveURL(new RegExp(`/collection/${kayaId}#help$`));
  await aisha.page.getByRole("link", { name: new RegExp(KAYA_REQUEST) }).click();
  await aisha.page.waitForURL(/\/tasks\/[0-9a-f-]{36}/);
  await expect(aisha.page.getByRole("heading", { level: 1, name: KAYA_REQUEST })).toBeVisible();
  // a member has no guest task screen: that address sends her back to the card and its real requests
  await aisha.page.goto(`/collection/${kayaId}/help`);
  await expect(aisha.page).toHaveURL(new RegExp(`/collection/${kayaId}(#help)?$`));
  await expect(aisha.page.getByTestId("guest-task")).toHaveCount(0);

  // Picking it up changes nothing on the card.
  await openRequest(aisha.page, KAYA_REQUEST);
  await aisha.page.getByTestId("task-claim").click();
  await expect(aisha.page.getByTestId("task-status")).toHaveText("In hand");
  const requestUrl = aisha.page.url();
  card = await kayaCard(aisha.page);
  await expect(card).toHaveAttribute("data-stage", "helping");

  // Unsafe text is stopped before it is sent; a plain answer goes for review.
  await aisha.page.goto(requestUrl);
  await aisha.page.locator("#task-answer").fill("Seen at Blk 12 #03-45, call 9123 4567");
  await expect(aisha.page.getByTestId("task-submit")).toBeDisabled();
  await aisha.page.locator("#task-answer").fill(ANSWER);
  await aisha.page.getByTestId("task-submit").click();
  await expect(aisha.page.getByTestId("task-waiting")).toBeVisible();
  await expect(aisha.page.getByTestId("task-status")).toHaveText("Waiting for review");
  // Aisha has no way to confirm her own answer.
  await expect(aisha.page.getByTestId("review-approve")).toHaveCount(0);

  // Waiting earns nothing.
  card = await kayaCard(aisha.page);
  await expect(card).toHaveAttribute("data-stage", "helping");
  await expect(aisha.page.getByTestId("fieldbook-pending")).toBeVisible();
  await expect(aisha.page.getByTestId("fieldbook-story")).toHaveCount(0);
  await shot(aisha.page, "card-waiting-for-review");

  // Mei, a different person, confirms it.
  await mei.page.goto("/tasks/review");
  await expect(mei.page.getByTestId("review-item").first()).toBeVisible();
  await shot(mei.page, "review-answers");
  const item = mei.page.getByTestId("review-item").filter({ hasText: KAYA_REQUEST });
  await expect(item).toContainText(ANSWER);
  await expect(item).toContainText("Aisha");
  await item.getByTestId("review-approve").click();
  await expect(mei.page.getByTestId("review-item").filter({ hasText: KAYA_REQUEST })).toHaveCount(0);
  await expect(mei.page.getByTestId("review-approved")).toContainText(KAYA_REQUEST);

  // Aisha's card is now the completed scene, with the approved story; still Introduced, because she never logged a sighting.
  card = await kayaCard(aisha.page);
  await expect(card).toHaveAttribute("data-stage", "friend");
  await expect(aisha.page.getByRole("heading", { level: 1 })).toHaveText(base === "met" ? "Neighbourhood Friend" : "Neighbourhood Friend · Introduced");
  await expect(aisha.page.getByTestId("fieldbook-why")).toHaveText("A neighbour confirmed your help with Kaya's profile.");
  await expect(aisha.page.getByTestId("fieldbook-story")).toContainText(/calico/i);
  await expect(aisha.page.getByTestId("fieldbook-history").locator('[data-kind="task_approved"][data-counted="true"]')).toHaveCount(3);
  await shot(aisha.page, "card-neighbourhood-friend");
  // "How this card grew": the earlier artwork can be looked at again, and looking changes nothing
  const compare = aisha.page.getByTestId("stage-compare");
  await expect(compare.getByTestId("compare-friend")).toHaveAttribute("aria-pressed", "true");
  // every artwork the card has had is a small card to tap, and the chosen one is shown large
  const large = compare.getByTestId("compare-large");
  await expect(large.getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "friend");
  await expect(compare).toContainText("As it is now");
  await compare.getByTestId("compare-helping").click();
  await expect(large).toHaveAttribute("data-stage", "helping");
  await expect(large.getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "helping");
  await expect(compare.getByTestId("compare-helping")).toHaveAttribute("aria-pressed", "true");
  await expect(compare).toContainText("As it was");
  await expect(card).toHaveAttribute("data-stage", "friend"); // the card itself is untouched
  await expect(compare.getByTestId("compare-helping")).toHaveAccessibleName("Helping Hand");
  await expect(compare.getByTestId("compare-friend")).toHaveAccessibleName("Neighbourhood Friend");
  // the album agrees, and a finished card offers nothing more to do
  await aisha.page.goto(`/collection?card=${kayaId}`);
  await expect(aisha.page.getByTestId("front-card").getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "friend");
  await expect(aisha.page.getByTestId("help-cat")).toHaveCount(0);
  await expect(aisha.page.getByTestId("view-card")).toHaveText("View Kaya's card");
  await aisha.page.goto(requestUrl);
  await expect(aisha.page.getByTestId("task-confirmed")).toContainText("Mei confirmed your answer.");

  // Confirming someone's work earns the reviewer nothing: Mei's Kaya card is absent, or at most her own first hello.
  await mei.page.goto(`/collection/${kayaId}`);
  const meiCard = mei.page.getByTestId("fieldbook-card");
  await expect(meiCard.first().or(mei.page.getByTestId("fieldbook-nocard"))).toBeVisible();
  if (await meiCard.count()) await expect(meiCard.first()).toHaveAttribute("data-stage", "met");
  else await expect(mei.page.getByTestId("fieldbook-nocard")).toBeVisible();

  // The approval can be withdrawn with a reason, and the card steps back down at once.
  await mei.page.goto("/tasks/review");
  const approved = mei.page.getByTestId("review-approved").getByRole("listitem").filter({ hasText: KAYA_REQUEST });
  await approved.getByTestId("review-withdraw").click();
  await approved.getByRole("textbox").fill("Approved the wrong answer by mistake");
  await approved.getByTestId("review-withdraw-confirm").click();
  await expect(mei.page.getByTestId("review-approved").getByRole("listitem").filter({ hasText: KAYA_REQUEST })).toHaveCount(0);
  card = await kayaCard(aisha.page);
  await expect(card).toHaveAttribute("data-stage", "helping");
  await expect(aisha.page.getByTestId("fieldbook-story")).toHaveCount(0);
  await expect(aisha.page.getByTestId("compare-friend")).toHaveCount(0); // artwork the card no longer has is not shown
  await expect(aisha.page.getByTestId("fieldbook-history")).toContainText("An earlier approval was withdrawn");
  await expect(aisha.page.getByTestId("fieldbook-history")).toContainText("Approved the wrong answer by mistake");

  await aisha.context.close();
  await mei.context.close();
});

test("a moderator posts a request, cannot pick up their own, and must say it is an everyday need", async ({ page }) => {
  await signIn(page, "Devi");
  await page.goto("/tasks/new");
  await page.locator("#task-cat").selectOption({ label: "Pepper" });
  await page.locator("#task-title").fill("Check Pepper's coat colour against the photos");
  await expect(page.getByTestId("task-post")).toBeDisabled();                       // the everyday-need box is not ticked
  await page.getByTestId("task-confirm").check();
  await page.locator("#task-detail").fill("Meet me at Blk 12 #03-45");
  await expect(page.getByTestId("task-post")).toBeDisabled();                       // an address is not allowed in shared text
  await page.locator("#task-detail").fill("Say whether grey is still the right word.");
  await page.getByTestId("task-post").click();
  await page.waitForURL(/\/tasks\/[0-9a-f-]{36}\?posted=1/);
  await expect(page.getByTestId("task-status")).toHaveText("Open");
  await expect(page.getByTestId("task-claim")).toHaveCount(0);
  await expect(page.getByTestId("task-blocked")).toHaveText("You asked for this, so a different neighbour needs to do it.");
  // posting earned Devi nothing: no Pepper card, or at most her own first hello from an earlier sighting
  const pepperId = await openCat(page, "Pepper");
  await page.goto(`/collection/${pepperId}`);
  const deviCard = page.getByTestId("fieldbook-card");
  await expect(deviCard.first().or(page.getByTestId("fieldbook-nocard"))).toBeVisible();
  if (await deviCard.count()) await expect(deviCard.first()).toHaveAttribute("data-stage", "met");
  else {
    await expect(page.getByTestId("fieldbook-nocard")).toBeVisible();
    // the new request shows here as something she could do, were it not her own; it is not credit
    await expect(page.getByTestId("fieldbook-nocard")).toHaveAttribute("data-pending", "0");
  }
});

test("first hello: Ben's first saved sighting of Ginger stamps his card once, quietly", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, "Ben");
  await page.goto("/collection");
  await expect(page.getByRole("heading", { name: "Collection", level: 1 })).toBeVisible();
  // A cat Ben has not met yet. Earlier specs in the same run may have saved sightings as Ben, so Ginger is the
  // first choice, not an assumption: the stamp is always exercised on a real first sighting.
  let name = "";
  for (const candidate of ["Ginger", "Kaya", "Kopi", "Oreo", "Pepper", "Mochi"]) {
    if (!(await page.getByRole("link", { name: new RegExp(`^${candidate}'s card`) }).count())) { name = candidate; break; }
  }
  expect(name, "Ben has already met every demo cat, so a first sighting cannot be tested").not.toBe("");
  note("first-hello-cat", name);
  const cardsBefore = await page.getByTestId("fieldbook-album").getByTestId("fieldbook-card").count();

  const id = await openCat(page, name);
  // looking at the profile, or at the empty card page, earns nothing
  await page.goto(`/collection/${id}`);
  await expect(page.getByTestId("fieldbook-nocard")).toBeVisible();
  await expect(page.getByTestId("fieldbook-nocard")).toContainText(`A card starts when you save a sighting of ${name} you made yourself`);
  await page.goto(`/cats/${id}/log`);
  await page.getByRole("button", { name: "Seen", exact: true }).click();
  await page.getByTestId("save-log").click();
  await expect(page).toHaveURL(new RegExp(`/cats/${id}\\?saved=`));

  // Non-blocking: a polite status, not a dialog.
  const toast = page.getByTestId("stamp-toast");
  await expect(toast).toBeVisible();
  await expect(toast).toHaveAttribute("role", "status");
  await expect(toast.getByText(`You met ${name}!`, { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(toast.getByRole("button", { name: "Dismiss" })).toBeVisible();
  await shot(page, "first-hello-stamp");
  await toast.getByRole("link", { name: "View card" }).click();
  // the card arrives as its own moment: the stage name as the title, the new card, one line saying why
  await page.waitForURL(new RegExp(`/collection/${id}\\?from=stamp`));
  const reveal = page.getByTestId("reveal");
  await expect(reveal).toHaveAttribute("data-stage", "met");
  await expect(reveal.getByRole("heading", { level: 1 })).toHaveText("Met");
  await expect(page.getByTestId("reveal-line")).toHaveText(`You met ${name}. Only you see this card.`);
  const card = page.getByTestId("fieldbook-card").first();
  await expect(card).toHaveAttribute("data-base", "met");
  await expect(card).toHaveAttribute("data-stage", "met");
  await expect(page.getByTestId("fieldbook-why")).toHaveText(new RegExp(name));
  await shot(page, "card-met");
  // it is in the album, in front, and on the map's tray; the pin carries the small "met" stamp
  await page.goto("/collection");
  await expect(page.getByTestId("front-card")).toHaveAccessibleName(`${name}'s card: Met`);
  await expect(page.getByTestId("fieldbook-chapter")).toHaveText("Met");
  await expect(page.getByTestId("fieldbook-album").getByTestId("fieldbook-card")).toHaveCount(cardsBefore + 1);
  await page.goto("/");
  await homeReady(page);
  await expect(page.getByTestId("collection-tray")).toBeVisible();
  await expect(page.getByTestId(`tray-${name}`).getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "met");

  // A second sighting changes nothing and shows no toast.
  await page.goto(`/cats/${id}/log`);
  await page.getByRole("button", { name: "Seen", exact: true }).click();
  await page.getByTestId("save-log").click();
  // the form may ask "Save anyway" for a repeat within minutes; either way no celebration follows
  await Promise.race([
    page.waitForURL(new RegExp(`/cats/${id}\\?saved=`)),
    expect(page.getByTestId("save-log")).toHaveText("Save anyway"),
  ]).catch(() => {});
  if (!/[?&]saved=/.test(page.url())) await page.getByTestId("save-log").click();
  await expect(page).toHaveURL(new RegExp(`/cats/${id}\\?saved=`));
  await expect(page.getByTestId("stamp-toast")).toHaveCount(0);
  await page.goto(`/collection/${id}`);
  await expect(page.getByTestId("fieldbook-card").first()).toHaveAttribute("data-stage", "met"); // seeing a cat twice is not help
  await expect(page.getByTestId("reveal")).toHaveCount(0); // and an ordinary visit to the card is not a celebration

  // "That wasn't the cat I thought": Ben can take his own stamp off, in two steps. The card goes; the care log stays.
  await page.getByTestId("stamp-remove").click();
  await expect(page.getByTestId("fieldbook-card").first()).toBeVisible(); // nothing happens on the first step
  await page.getByTestId("stamp-remove-confirm").click();
  await expect(page.getByTestId("fieldbook-nocard")).toBeVisible();
  await expect(page.getByTestId("fieldbook-card")).toHaveCount(0);
  await page.goto("/collection");
  await expect(page.getByRole("link", { name: new RegExp(`^${name}'s card`) })).toHaveCount(0);
  await page.goto(`/cats/${id}`);
  await expect(page.getByRole("link", { name: /Ben saw/ }).first()).toBeVisible();
});

test("the map's tray holds the member's own cards, most recent first, and every control in it is at least 48px", async ({ browser }) => {
  test.setTimeout(180_000);
  const aisha = await session(browser, "Aisha", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  const page = aisha.page;
  await homeReady(page);
  // Aisha has her seeded Kaya card. A second card makes the tray a row of cards; if no earlier spec gave her one,
  // she earns it here the only way a member can, with a sighting of her own.
  if ((await page.locator('a[data-testid^="tray-"]:has([data-testid="fieldbook-card"])').count()) < 2) {
    const id = await openCat(page, "Pepper");
    await page.goto(`/cats/${id}/log`);
    await page.getByRole("button", { name: "Seen", exact: true }).click();
    await page.getByTestId("save-log").click();
    await expect(page).toHaveURL(new RegExp(`/cats/${id}\\?saved=`));
    await page.goto("/");
    await homeReady(page);
  }
  const tray = page.getByTestId("collection-tray");
  await expect(tray).toBeVisible();
  const cards = tray.locator('a[data-testid^="tray-"]:has([data-testid="fieldbook-card"])');
  const count = await cards.count();
  expect(count).toBeGreaterThanOrEqual(2);
  note("tray-cards", (await cards.evaluateAll((els) => els.map((el) => el.querySelector('[data-testid="fieldbook-card"]')?.getAttribute("aria-label")))).join(" | "));
  await expect(tray.getByTestId("tray-Kaya")).toHaveAccessibleName(/^Kaya's card: (Helping Hand|Neighbourhood Friend)/);
  // one way from the tray to the whole album: "All N" once the row is full of cards, a sentence beside them before that
  if (count >= 3) await expect(tray.getByTestId("tray-all")).toHaveText(`All ${count}`);
  await expect(tray.getByTestId(count >= 3 ? "tray-all" : "tray-help")).toHaveAttribute("href", /^\/collection/);
  await expect(tray.getByTestId("tray-scan")).toHaveAttribute("href", "/scan");
  // the tray shows cards the viewer holds and nothing else: no empty slots, no silhouettes of cats still to find
  await expect(tray.getByTestId("fieldbook-card")).toHaveCount(count);
  await expect(tray).not.toContainText(/\?|locked|to find|\d+\s*\/\s*\d+/i);
  // pins of cats she has a card for say so; the others do not
  await expect(page.locator('[data-testid^="marker-"][data-met="1"]').or(page.locator('[data-testid^="cluster-"]')).first()).toBeVisible();
  expect(await smallTargets(page, '[data-testid="home"] button, [data-testid="home"] a, nav[aria-label="Main"] a'), "Home with a tray of cards").toEqual([]);
  // the panel still leaves the map most of the phone
  const panel = (await page.getByTestId("sheet").boundingBox())!;
  expect(panel.height, "the tray's height").toBeLessThan(844 * 0.3);
  await page.screenshot({ path: "docs/evidence/release/fieldbook/home-tray-390.png" });
  // under "Continue your collection" the first card is the most recent one, and it opens that card
  await expect(tray.getByTestId("continue-collection")).toHaveText("Continue your collection");
  const latest = (await cards.first().getAttribute("data-testid"))!.replace("tray-", "");
  await cards.first().click();
  await expect(page).toHaveURL(/\/collection\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("fieldbook-card").first()).toHaveAccessibleName(new RegExp(`^${latest}'s card`));
  await page.goBack();
  await homeReady(page);
  await page.getByTestId("tray-Kaya").click();
  await expect(page.getByTestId("fieldbook-card").first()).toHaveAccessibleName(/^Kaya's card/);
  // in the album another card comes to the front with one tap, without leaving the page
  await page.goto("/collection");
  const front = page.getByTestId("front-card");
  const frontName = ((await front.getByTestId("fieldbook-card").getAttribute("aria-label")) ?? "").split("'")[0];
  const other = page.getByTestId("fieldbook-album").locator('[data-testid^="album-"]').first();
  const otherName = ((await other.getAttribute("data-testid")) ?? "").replace("album-", "");
  await other.click();
  await expect(front).toHaveAccessibleName(new RegExp(`^${otherName}'s card`));
  await expect(page.getByTestId(`album-${frontName}`)).toBeVisible();
  await expect(page).toHaveURL(/\/collection\?card=/);
  // everything else about cats is one tap away: the directory of all cats, with search
  await page.getByTestId("collection-search").getByRole("searchbox").fill("long-haired");
  await page.getByTestId("collection-search").getByRole("button", { name: "Find" }).click();
  await expect(page).toHaveURL(/\/cats\?q=long-haired/);
  await expect(page.getByTestId("cat-grid").getByRole("link")).toHaveCount(1);
  await aisha.context.close();
});

test("hiding Fieldbook removes it for that member only, and care is unchanged", async ({ browser }) => {
  const chitra = await session(browser, "Chitra");
  const aisha = await session(browser, "Aisha");
  // the switch is on Profile ("care-only mode") and on the Collection page
  await chitra.page.goto("/me");
  const toggle = chitra.page.getByTestId("profile-game").getByTestId("fieldbook-hide");
  await expect(toggle).toHaveText("Switch to care-only mode");
  await toggle.click();
  await expect(chitra.page.getByTestId("profile-game").getByTestId("fieldbook-hide")).toHaveText("Turn the collection back on");
  await expect(chitra.page.getByTestId("profile-game")).toContainText("Care-only mode is on");
  await chitra.page.goto("/collection");
  await expect(chitra.page.getByRole("heading", { level: 1, name: "Collection" })).toBeVisible();
  await expect(chitra.page.getByText("You've hidden the collection.")).toBeVisible();
  await expect(chitra.page.getByTestId("yishun-together")).toHaveCount(0);
  await expect(chitra.page.getByTestId("fieldbook-card")).toHaveCount(0);
  await expect(chitra.page.getByTestId("fieldbook-album")).toHaveCount(0);
  // Home goes back to the plain care summary: no tray, no invitation, no stamps on pins
  await chitra.page.goto("/");
  await homeReady(chitra.page);
  for (const id of ["collection-tray", "continue-collection", "start-collection", "meet-invite"]) await expect(chitra.page.getByTestId(id)).toHaveCount(0);
  await expect(chitra.page.getByTestId("needs-help-line")).toHaveText(/cats? needs? a check|No cats need a check/);
  await expect(chitra.page.locator('[data-met="1"]')).toHaveCount(0);
  await chitra.page.goto("/community");
  await expect(chitra.page.getByTestId("yishun-together")).toHaveCount(0);
  await expect(chitra.page.getByTestId("community-requests")).toBeVisible();
  // a card address shows no card while it is hidden
  const id = await openCat(chitra.page, "Mochi");
  await chitra.page.goto(`/collection/${id}`);
  await expect(chitra.page).toHaveURL(/\/collection$/);
  await expect(chitra.page.getByTestId("fieldbook-card")).toHaveCount(0);
  // requests and care logging still work exactly as before
  await chitra.page.goto("/tasks");
  await expect(chitra.page.getByRole("heading", { level: 1, name: "Requests" })).toBeVisible();
  await chitra.page.goto(`/cats/${id}/log`);
  await expect(chitra.page.getByTestId("save-log")).toBeVisible();
  // someone else is unaffected
  await aisha.page.goto("/collection");
  await expect(aisha.page.getByTestId("yishun-together")).toBeVisible();
  await expect(aisha.page.getByTestId("fieldbook-album")).toBeVisible();
  // and it comes back as it was
  await chitra.page.goto("/collection");
  await expect(chitra.page.getByTestId("fieldbook-hide")).toHaveText("Turn the collection back on");
  await chitra.page.getByTestId("fieldbook-hide").click();
  await expect(chitra.page.getByTestId("yishun-together")).toBeVisible();
  await chitra.page.goto("/me");
  await expect(chitra.page.getByTestId("profile-game").getByTestId("fieldbook-hide")).toHaveText("Switch to care-only mode");
  await chitra.context.close();
  await aisha.context.close();
});

test("a guest sees a labelled sample that saves nothing, and cannot reach requests", async ({ browser }) => {
  // The old three-button sample is gone. What a guest is offered now is a scripted first encounter, labelled as a
  // sample and as not a recognition result. Looking at it, and even saying "yes, that is the cat", writes nothing.
  const guest = await guestSession(browser);
  const posts: string[] = [];
  guest.page.on("request", (r) => { if (r.method() !== "GET") posts.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  await guest.page.getByTestId("meet-invite").click();
  await expect(guest.page).toHaveURL(/\/scan\?meet=[0-9a-f-]{36}/);
  const result = guest.page.getByTestId("identify-result");
  await expect(result).toHaveAttribute("data-status", "scripted");
  await expect(result.getByTestId("fiction-tag")).toHaveText("Scripted sample · not a recognition result");
  await expect(result).toContainText("It is not a recognition result: no matching ran.");
  await expect(guest.page.getByTestId("scan-scope")).toHaveCount(0); // it does not borrow the wording of a real scan
  await shot(guest.page, "guest-sample");
  await guest.page.getByTestId("identify-yes").click();
  await expect(guest.page.getByTestId("scan-sighting")).toBeVisible();
  await guest.page.getByTestId("skip-sighting").click(); // "Not now"
  await expect(guest.page.getByTestId("identify-done")).toContainText("Nothing was saved.");
  expect(posts, "the sample must not write anything").toEqual([]);
  await guest.page.goto("/collection");
  await expect(guest.page.getByTestId("fieldbook-empty")).toBeVisible();
  await expect(guest.page.getByTestId("fieldbook-card")).toHaveCount(0);
  await expect(guest.page.getByTestId("yishun-together")).toHaveCount(0); // the real neighbourhood's weekly list is not a guest's
  await guest.page.reload();
  await expect(guest.page.getByTestId("fieldbook-empty")).toBeVisible(); // nothing was kept
  await guest.page.goto("/tasks");
  await expect(guest.page.getByTestId("task-row")).toHaveCount(0);
  await guest.page.goto("/tasks/new");
  await expect(guest.page).not.toHaveURL(/\/tasks\/new$/);
  await guest.context.close();
});

test("reduced motion: the card is simply there, with no animation running @webkit", async ({ browser }) => {
  const s = await session(browser, "Aisha", { reducedMotion: "reduce" });
  await s.page.goto("/collection");
  await s.page.getByTestId("fieldbook-album").getByTestId("front-card").click();
  await s.page.waitForURL(/\/collection\/[0-9a-f-]{36}$/); // the album (several cards) has given way to one card's page
  const card = s.page.getByTestId("fieldbook-card").first();
  await expect(card).toBeVisible();
  const running = await card.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length);
  expect(running).toBe(0);
  // the reveal is the one place a card animates in; under reduced motion it is simply the finished card
  await s.page.goto(`${new URL(s.page.url()).pathname}?from=stamp`);
  const revealed = s.page.getByTestId("reveal").getByTestId("fieldbook-card");
  await expect(revealed).toBeVisible();
  expect(await revealed.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length)).toBe(0);
  expect(await revealed.evaluate((el) => { const s = getComputedStyle(el); return s.opacity === "1" && (s.transform === "none" || s.transform === "matrix(1, 0, 0, 1, 0, 0)"); })).toBe(true);
  await s.context.close();
});
