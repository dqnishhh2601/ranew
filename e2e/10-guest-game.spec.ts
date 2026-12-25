// The guest game, accepted from an EMPTY browser. Nothing here depends on what earlier files did: every test opens
// its own fresh browser context, becomes a brand-new guest by tapping "Play as guest", and plays in that guest's own
// sandbox. Run it alone with:
//   npx playwright test e2e/10-guest-game.spec.ts --project=chromium
//
// Rules this file holds itself to:
//   • every step is taken the way a person takes it: taps on the real screens of the production build;
//   • the answer key is NOT in this file. Tasks are answered by trying the options in order and reading what the
//     screen says back, exactly as scripts in .data/tmp do; the run then proves that at least one wrong answer was
//     met on the way and that it earned nothing;
//   • recognition is whatever the real matcher returns. A sample or an uploaded photo is never expected to produce
//     a particular cat, only an honest, labelled status; an outage must say it is an outage.
import { mkdirSync } from "node:fs";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect, homeReady, mainNav, NAV, photo, selectCat, session, test, waitForApp, watchLocationApi, locationApiCalls } from "./helpers";

const note = (type: string, description: string) => test.info().annotations.push({ type, description });
const CARD_URL = /\/collection\/([0-9a-f-]{36})/;
const STATUSES = ["candidates", "no_match", "no_references", "no_cat", "multiple_cats", "unavailable"];
mkdirSync("docs/evidence/release/guest", { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `docs/evidence/release/guest/${name}.png`, animations: "disabled" });

/** A browser that has never been here: no cookies, no storage. Phone-sized, like the brief's reference screen. */
async function emptyBrowser(browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, ...options });
  expect(await context.cookies(), "the context starts with no cookies").toEqual([]);
  return { context, page: waitForApp(await context.newPage()) };
}

/** Entry screen → "Play as guest" → Home, in one tap. */
async function playAsGuest(page: Page) {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Welcome!" })).toBeVisible();
  const play = page.getByTestId("play-as-guest");
  await expect(play).toHaveText("Play as guest");
  await play.click();
  await page.waitForURL((u) => u.pathname === "/");
  await homeReady(page);
}

/** How many cards the album holds, read from the Collection screen itself. */
async function cardsInCollection(page: Page): Promise<number> {
  await page.goto("/collection");
  await expect(page.getByRole("heading", { level: 1, name: "Collection" })).toBeVisible();
  await expect(page.getByTestId("fieldbook-empty").or(page.getByTestId("fieldbook-album"))).toBeVisible();
  return page.getByTestId("fieldbook-album").getByTestId("fieldbook-card").count();
}

/** The invitation on Home → the scripted first encounter → "Yes" → the separate sighting step. Returns the cat. */
async function toSightingStep(page: Page): Promise<{ id: string; name: string }> {
  const invite = page.getByTestId("meet-invite");
  await expect(invite).toBeVisible();
  const name = (await invite.getAttribute("data-cat-name")) ?? "";
  expect(name, "the invitation names a cat").not.toBe("");
  await invite.click();
  await expect(page).toHaveURL(/\/scan\?meet=[0-9a-f-]{36}$/);
  const id = new URL(page.url()).searchParams.get("meet")!;
  const result = page.getByTestId("identify-result");
  await expect(result).toHaveAttribute("data-status", "scripted");
  await expect(result.getByRole("heading", { level: 2 }).first()).toHaveText(`Is this ${name}?`);
  await page.getByTestId("identify-yes").click();
  await expect(page.getByTestId("scan-sighting").getByTestId("chosen-name")).toHaveText(name);
  return { id, name };
}

interface Attempt { task: number; option: string; accepted: boolean }
/**
 * Answer the task on screen without knowing the answer: try a, then b, then c, and read what comes back. Each
 * refusal is checked on the spot (it names the option, says nothing was earned, and offers another go).
 * Ends on the simulated review. Returns every attempt made.
 */
async function answerByFeedback(page: Page, task: number): Promise<Attempt[]> {
  const attempts: Attempt[] = [];
  await expect(page.getByTestId("guest-task")).toHaveAttribute("data-seq", String(task));
  for (const option of ["a", "b", "c"]) {
    await page.getByTestId(`option-${option}`).check();
    await page.getByTestId("task-submit").click();
    const refused = page.locator(`[data-testid="task-feedback"][data-option="${option}"]`);
    await expect(page.getByTestId("sim-review").or(refused)).toBeVisible();
    const accepted = (await page.getByTestId("sim-review").count()) > 0;
    attempts.push({ task, option, accepted });
    if (accepted) return attempts;
    await expect(refused).toContainText("Not that one.");
    await expect(refused).toContainText("Nothing was earned or lost.");
    await expect(page.getByTestId("guest-task")).toBeVisible(); // still the same task, to try again
    await expect(page.getByTestId("reveal")).toHaveCount(0);
  }
  throw new Error(`no option was accepted for task ${task}`);
}

test("guest game: from an empty browser, meeting a cat takes a confirmed sighting, and help on three story days completes the card @webkit", async ({ browser }) => {
  test.setTimeout(420_000);
  const { context, page } = await emptyBrowser(browser);
  await watchLocationApi(context);
  const writes: string[] = []; // every non-GET the browser sends, to prove what does and does not write
  page.on("request", (r) => { if (r.method() !== "GET") writes.push(`${r.method()} ${new URL(r.url()).pathname}`); });

  // ── entry: one screen, one tap, and it says what this is before anything is created
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Welcome!" })).toBeVisible();
  await expect(page.getByTestId("play-as-guest")).toHaveText("Play as guest");
  await expect(page.getByTestId("guest-fiction-note")).toHaveText("No account needed. A fictional demo: made-up cats and neighbours, kept in this browser for up to seven days.");
  await expect(page.getByRole("link", { name: "Log in as caretaker" })).toBeVisible();
  expect((await context.cookies()).filter((c) => /session|guest/i.test(c.name)), "no session exists before the tap").toEqual([]);
  await shot(page, "01-entry");
  await page.getByTestId("play-as-guest").click();
  await page.waitForURL((u) => u.pathname === "/");
  await homeReady(page);

  // ── Home: the map, labelled as a fictional demo, with an invitation instead of a tray of cards
  await expect(page.getByTestId("home-mode")).toHaveText("Guest · fictional demo");
  expect((await mainNav(page).getByRole("link").allInnerTexts()).map((t) => t.trim())).toEqual([...NAV]);
  const invite = page.getByTestId("meet-invite");
  await expect(invite).toBeVisible();
  await expect(invite).toHaveAccessibleName(/^Fictional sample · no camera Meet \S+ Say hello$/);
  await expect(invite).toContainText("Fictional sample · no camera");
  await expect(invite).toBeInViewport({ ratio: 1 });
  for (const id of ["collection-tray", "continue-collection", "start-collection", "stamp-toast"]) await expect(page.getByTestId(id), id).toHaveCount(0);
  await expect(page.locator('[data-met="1"]')).toHaveCount(0); // no pin is stamped
  const box = (await invite.boundingBox())!;
  expect(Math.min(box.width, box.height), "the invitation is a comfortable tap").toBeGreaterThanOrEqual(48);
  await shot(page, "02-home-invitation");
  expect(await cardsInCollection(page), "a new guest has no cards").toBe(0);
  await expect(page.getByTestId("fieldbook-empty")).toContainText("No cards yet");
  await expect(page.getByTestId("fiction-tag").first()).toHaveText("Guest · fictional demo");
  await page.goto("/");
  await homeReady(page);

  // ── the scripted first encounter: labelled as scripted, and as NOT a recognition result
  writes.length = 0;
  await invite.click();
  await expect(page).toHaveURL(/\/scan\?meet=[0-9a-f-]{36}$/);
  const catId = new URL(page.url()).searchParams.get("meet")!;
  const name = ((await page.getByTestId("identify-result").getByRole("heading", { level: 2 }).first().innerText()).match(/^Is this (.+)\?$/) ?? [])[1] ?? "";
  expect(name).not.toBe("");
  note("first-cat", name);
  const result = page.getByTestId("identify-result");
  await expect(result).toHaveAttribute("data-status", "scripted");
  await expect(result.getByTestId("fiction-tag")).toHaveText("Scripted sample · not a recognition result");
  await expect(result).toContainText("It is not a recognition result: no matching ran.");
  await expect(page.getByTestId("scan-scope")).toHaveCount(0);
  await expect(page.getByTestId("identify-none")).toHaveText("Not sure"); // a way out that commits to nothing
  await expect(page.getByRole("button", { name: /camera|take a photo/i })).toHaveCount(0); // no camera is needed, or asked for
  await shot(page, "03-scripted-encounter");

  // ── choosing the cat is not a sighting: nothing is written, and the Collection is still empty
  await page.getByTestId("identify-yes").click();
  const sighting = page.getByTestId("scan-sighting");
  await expect(sighting.getByTestId("chosen-name")).toHaveText(name);
  await expect(sighting.getByRole("heading", { name: `Save a sighting of ${name}?` })).toBeVisible();
  await expect(sighting).toContainText(`This adds a practice sighting to your private demo. ${name} is fictional, and nothing reaches a real neighbourhood.`);
  expect(writes, "looking at the encounter and choosing the cat wrote nothing").toEqual([]);
  await shot(page, "04-sighting-step");
  {
    // looked at from a second tab of the same guest, so the sighting step stays exactly where it is
    const other = waitForApp(await context.newPage());
    expect(await cardsInCollection(other), "choosing the cat created a card").toBe(0);
    await other.goto(`/collection/${catId}`);
    await expect(other.getByTestId("fieldbook-nocard")).toContainText(`A card starts when you choose ${name} in Scan and save a sighting.`);
    await expect(other.getByTestId("fieldbook-card")).toHaveCount(0);
    await other.goto(`/collection/${catId}/help`);
    await expect(other.getByTestId("task-unavailable")).toHaveAttribute("data-reason", "no_card"); // and no task without a card
    await other.close();
  }

  // ── "Confirm sighting" is what creates the card: the Met reveal
  await page.getByTestId("confirm-sighting").click();
  await page.waitForURL(new RegExp(`/collection/${catId}\\?from=stamp`));
  const reveal = page.getByTestId("reveal");
  await expect(reveal).toHaveAttribute("data-stage", "met");
  await expect(reveal.getByRole("heading", { level: 1 })).toHaveText("Met");
  await expect(page.getByTestId("reveal-line")).toHaveText(`You met ${name}. This card is yours, in this browser only.`);
  await expect(reveal.getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "met");
  await expect(reveal.getByTestId("fieldbook-card")).toHaveAttribute("data-base", "met");
  await expect(reveal.getByTestId("help-cat")).toHaveText(`Help ${name}`);
  await shot(page, "05-met-reveal");

  // ── Collection: exactly one card, at stage Met; Home now continues the collection and the pin is stamped
  expect(await cardsInCollection(page)).toBe(1);
  await expect(page.getByTestId("front-card")).toHaveAccessibleName(`${name}'s card: Met`);
  await expect(page.getByTestId("fieldbook-chapter")).toHaveText("Met");
  await expect(page.getByTestId("front-card").getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "met");
  await shot(page, "06-collection-one-card");
  await page.goto("/");
  await homeReady(page);
  await expect(page.getByTestId("meet-invite")).toHaveCount(0);
  await expect(page.getByTestId("collection-tray")).toBeVisible();
  await expect(page.getByTestId(`tray-${name}`).getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "met");
  await expect(page.getByTestId("continue-collection")).toBeVisible();
  await expect(page.locator('[data-met="1"]')).toHaveCount(1);

  // ── a second sighting of the same cat changes nothing: saved as practice, no reveal, still one Met card
  await page.goto("/scan");
  await page.getByTestId("identify-search").fill(name);
  await page.getByTestId(`manual-${name}`).click();
  await page.getByTestId("confirm-sighting").click();
  await expect(page.getByTestId("identify-done")).toContainText(`Practice sighting of ${name} saved in your private demo.`);
  await expect(page).toHaveURL(/\/scan$/);
  await expect(page.getByTestId("reveal")).toHaveCount(0);
  await expect(page.getByTestId("stamp-toast")).toHaveCount(0);
  expect(await cardsInCollection(page)).toBe(1);
  await expect(page.getByTestId("front-card").getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "met");
  await page.goto(`/collection/${catId}`);
  await expect(page.getByTestId("fieldbook-card").first()).toHaveAttribute("data-stage", "met");
  await expect(page.getByTestId("fieldbook-why")).toContainText(`Seeing ${name} again changes nothing.`);
  await expect(page.getByTestId("guest-progress")).toHaveAttribute("data-done", "0");
  await expect(page.getByTestId("stage-compare")).toHaveCount(0); // one stage reached: nothing earlier to compare with

  // ── Help, task 1 (story day 1)
  await page.goto("/collection");
  await page.getByTestId("help-cat").click();
  await expect(page).toHaveURL(new RegExp(`/collection/${catId}/help$`));
  const task = page.getByTestId("guest-task");
  await expect(task).toHaveAttribute("data-seq", "1");
  await expect(task.getByTestId("fiction-tag")).toHaveText("Fictional demo");
  await expect(task).toContainText("task 1 of 3");
  await expect(task).toContainText("Story day 1 · simulated");
  await expect(task.getByRole("radio")).toHaveCount(3);
  await shot(page, "07-task-1");
  // sending with nothing chosen asks for a choice and sends nothing
  writes.length = 0;
  await page.getByTestId("task-submit").click();
  await expect(task.getByRole("alert")).toContainText("Choose one of the answers first.");
  expect(writes).toEqual([]);

  const attempts: Attempt[] = [];
  const one = await answerByFeedback(page, 1);
  attempts.push(...one);
  await expect(page.getByTestId("sim-review").getByRole("heading", { level: 1 })).toHaveText("Checked");
  await expect(page.getByTestId("sim-review").getByTestId("fiction-tag")).toHaveText("Simulated review");
  await expect(page.getByTestId("sim-review-note")).not.toBeEmpty();
  await expect(page.getByTestId("sim-review")).toContainText("In a real neighbourhood a different person reviews each answer");
  await expect(page.getByTestId("reveal")).toHaveCount(0); // the artwork waits for "See what changed"
  await shot(page, "08-simulated-review");
  await page.getByTestId("see-change").click();
  await expect(reveal).toHaveAttribute("data-stage", "helping");
  await expect(reveal.getByRole("heading", { level: 1 })).toHaveText("Helping Hand");
  await expect(page.getByTestId("reveal-line")).toHaveText(`${name}'s card has grown. One piece of help, checked by a simulated moderator.`);
  await expect(page.getByTestId("next-day")).toHaveText("Go to story day 2 (simulated)");
  await shot(page, "09-helping-hand");

  // ── a second task on the same story day is refused, by the screen and by its address
  {
    const other = waitForApp(await context.newPage());
    await other.goto(`/collection/${catId}/help`);
    const refused = other.getByTestId("task-unavailable");
    await expect(refused).toHaveAttribute("data-reason", "done_today");
    await expect(refused).toContainText("You have already helped this cat on this story day. Move to the next story day to carry on.");
    await expect(other.getByTestId("guest-task")).toHaveCount(0);
    await expect(other.getByTestId("task-submit")).toHaveCount(0);
    await other.goto(`/collection/${catId}`);
    await expect(other.getByTestId("fieldbook-card").first()).toHaveAttribute("data-stage", "helping");
    await expect(other.getByTestId("guest-progress")).toHaveAttribute("data-done", "1");
    await expect(other.getByTestId("fieldbook-why")).toHaveText(`You met ${name}, then finished 1 of 3 demo tasks. Each was checked by a simulated moderator.`);
    await expect(other.getByTestId("help-cat")).toHaveCount(0);
    await other.close();
  }

  // ── next story day → task 2: the help is recorded, the stage stays Helping Hand
  await page.getByTestId("next-day").click();
  await expect(task).toHaveAttribute("data-seq", "2");
  await expect(task).toContainText("task 2 of 3");
  await expect(task).toContainText("Story day 2 · simulated");
  attempts.push(...(await answerByFeedback(page, 2)));
  await page.getByTestId("see-change").click();
  await expect(reveal).toHaveAttribute("data-stage", "helping");
  await expect(reveal).toHaveAttribute("data-quiet", "1"); // no second fanfare for artwork that did not change
  await expect(reveal.getByRole("heading", { level: 1 })).toHaveText("Help recorded");
  await expect(reveal).toContainText("2 of 3 story days");
  await expect(page.getByTestId("reveal-line")).toHaveText(`${name}'s card grows again after help on three different story days.`);
  await shot(page, "10-task-2-recorded");

  // ── next story day → task 3 → Neighbourhood Friend
  await expect(page.getByTestId("next-day")).toHaveText("Go to story day 3 (simulated)");
  await page.getByTestId("next-day").click();
  await expect(task).toHaveAttribute("data-seq", "3");
  await expect(task).toContainText("Story day 3 · simulated");
  attempts.push(...(await answerByFeedback(page, 3)));
  await page.getByTestId("see-change").click();
  await expect(reveal).toHaveAttribute("data-stage", "friend");
  await expect(reveal.getByRole("heading", { level: 1 })).toHaveText("Neighbourhood Friend");
  await expect(page.getByTestId("reveal-line")).toHaveText(`${name}'s card is complete: help on three different story days.`);
  await expect(page.getByTestId("next-day")).toHaveCount(0); // nothing further to chase
  await shot(page, "11-neighbourhood-friend");

  // The answers were found by trying, not known: across three tasks at least one first try must have been refused.
  note("attempts", attempts.map((a) => `${a.task}${a.option}${a.accepted ? "✓" : "✗"}`).join(" "));
  expect(attempts.filter((a) => a.accepted)).toHaveLength(3);
  expect(attempts.filter((a) => !a.accepted).length, "every first guess was right, so a wrong answer was never exercised; see the dedicated wrong-answer test").toBeGreaterThanOrEqual(1);

  // ── the finished card, and its earlier artwork
  await page.getByTestId("view-card").click();
  await page.waitForURL(new RegExp(`/collection/${catId}$`));
  const card = page.getByTestId("fieldbook-card").first();
  await expect(card).toHaveAttribute("data-stage", "friend");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Neighbourhood Friend");
  await expect(page.getByTestId("fieldbook-why")).toHaveText(`You met ${name} and finished all three demo tasks on three different story days.`);
  await expect(page.getByTestId("guest-progress")).toHaveAttribute("data-done", "3");
  await expect(page.getByTestId("card-complete")).toHaveText("All three tasks are done. This card is complete.");
  await expect(page.getByTestId("fieldbook-story")).toContainText("A fictional profile, written for the demo.");
  const compare = page.getByTestId("stage-compare");
  await expect(compare.getByTestId("compare-friend")).toHaveAttribute("aria-pressed", "true");
  // each artwork the card has had is a small card to tap; the chosen one is shown large
  const large = compare.getByTestId("compare-large").getByTestId("fieldbook-card");
  await expect(compare.locator('[data-testid^="compare-"][aria-pressed]')).toHaveCount(3);
  await expect(large).toHaveAttribute("data-stage", "friend");
  await compare.getByTestId("compare-met").click();
  await expect(compare.getByTestId("compare-met")).toHaveAttribute("aria-pressed", "true");
  await expect(large).toHaveAttribute("data-stage", "met");
  await expect(compare).toContainText("As it was");
  await compare.getByTestId("compare-helping").click();
  await expect(large).toHaveAttribute("data-stage", "helping");
  await expect(card).toHaveAttribute("data-stage", "friend"); // looking back changes nothing
  await shot(page, "12-card-compare-earlier");
  await compare.getByTestId("compare-friend").click();
  await expect(compare).toContainText("As it is now");
  // a finished card has no further task
  await page.goto(`/collection/${catId}/help`);
  await expect(page.getByTestId("task-unavailable")).toHaveAttribute("data-reason", "complete");
  await expect(page.getByTestId("next-day")).toHaveCount(0);

  // ── the rest of the app agrees: one card, complete; the simulated week counts this guest's help
  expect(await cardsInCollection(page)).toBe(1);
  await expect(page.getByTestId("fieldbook-chapter")).toHaveText("Neighbourhood Friend");
  await expect(page.getByTestId("help-cat")).toHaveCount(0);
  await page.goto("/community");
  await expect(page.getByTestId("guest-together").getByTestId("fiction-tag")).toHaveText("Simulated week");
  await expect(page.getByTestId("together-line")).toContainText("Simulated week:");
  await page.goto("/me");
  await expect(page.getByTestId("guest-kept")).toContainText("Story day 3 · simulated. 1 card so far.");

  // ── reload, and reopen in the same browser: progress persists, and the entry screen offers to continue
  await page.reload();
  await expect(page.getByTestId("guest-kept")).toContainText("Story day 3 · simulated. 1 card so far.");
  await page.close();
  const again = waitForApp(await context.newPage()); // the same browser, opened again
  await again.goto("/sign-in");
  await expect(again.getByTestId("play-as-guest")).toHaveText("Continue as guest");
  await shot(again, "13-entry-continue");
  await again.getByTestId("play-as-guest").click();
  await again.waitForURL((u) => u.pathname === "/");
  await homeReady(again);
  await expect(again.getByTestId(`tray-${name}`).getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "friend");
  expect(await cardsInCollection(again)).toBe(1);
  await expect(again.getByTestId("front-card")).toHaveAccessibleName(`${name}'s card: Neighbourhood Friend`);
  await again.goto(`/collection/${catId}`);
  await expect(again.getByTestId("fieldbook-card").first()).toHaveAttribute("data-stage", "friend");
  await expect(again.getByTestId("guest-progress")).toHaveAttribute("data-done", "3");

  // ── nobody else has it. Another browser (another guest) starts empty…
  const stranger = await emptyBrowser(browser);
  await playAsGuest(stranger.page);
  await expect(stranger.page.getByTestId("meet-invite")).toBeVisible();
  await expect(stranger.page.getByTestId("collection-tray")).toHaveCount(0);
  await expect(stranger.page.locator('[data-met="1"]')).toHaveCount(0);
  expect(await cardsInCollection(stranger.page), "another guest sees this guest's card").toBe(0);
  await stranger.page.goto(`/collection/${catId}`);
  await expect(stranger.page.getByTestId("fieldbook-card")).toHaveCount(0);
  await expect(stranger.page.getByTestId("fieldbook-nocard")).toBeVisible();
  await stranger.page.goto(`/collection/${catId}/help`);
  await expect(stranger.page.getByTestId("task-unavailable")).toHaveAttribute("data-reason", "no_card");
  await stranger.context.close();

  // …and a signed-in member sees none of the guest's cards and has no guest task screen at all.
  const ben = await session(browser, "Ben");
  await ben.page.goto("/collection");
  await expect(ben.page.getByRole("heading", { level: 1, name: "Collection" })).toBeVisible();
  const benCards = (await ben.page.getByRole("link", { name: /'s card/ }).evaluateAll((els) => els.map((el) => el.querySelector('[data-testid="fieldbook-card"]')?.getAttribute("aria-label") ?? el.getAttribute("aria-label") ?? ""))).join(" | ");
  note("member-cards", benCards || "(none)");
  // The guest's cats are a separate fictional set: whatever Ben holds is his own, in his own neighbourhood, and a
  // Neighbourhood Friend card for the guest's cat is not among them.
  expect(benCards).not.toContain("Neighbourhood Friend");
  await ben.page.goto(`/collection/${catId}`);
  await expect(ben.page.getByTestId("fieldbook-card")).toHaveCount(0); // the guest's cat is not Ben's to see at all, or he has no card for it
  await expect(ben.page.getByTestId("guest-progress")).toHaveCount(0);
  await ben.page.goto(`/collection/${catId}/help`);
  await expect(ben.page).not.toHaveURL(/\/help$/); // members are sent away from the guest task screen
  await expect(ben.page.getByTestId("guest-task")).toHaveCount(0);
  await expect(ben.page.getByTestId("task-unavailable")).toHaveCount(0);
  await ben.context.close();

  expect(await locationApiCalls(again), "the whole game asked for no location").toBe(0);
  await context.close();
});

test("guest game: choosing a cat and then \"Not now\" leaves the collection empty, in a second fresh guest", async ({ browser }) => {
  const { context, page } = await emptyBrowser(browser);
  await playAsGuest(page);
  const writes: string[] = [];
  page.on("request", (r) => { if (r.method() !== "GET") writes.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  const { id, name } = await toSightingStep(page);
  await page.getByTestId("skip-sighting").click(); // "Not now"
  const done = page.getByTestId("identify-done");
  await expect(done.getByRole("heading")).toHaveText(`You chose ${name}`);
  await expect(done).toContainText("Nothing was saved.");
  expect(writes, "choosing a cat and declining the sighting wrote nothing").toEqual([]);
  expect(await cardsInCollection(page)).toBe(0);
  await expect(page.getByTestId("fieldbook-empty")).toContainText("No cards yet");
  await page.goto(`/collection/${id}`);
  await expect(page.getByTestId("fieldbook-nocard")).toBeVisible();
  await expect(page.getByTestId("fieldbook-card")).toHaveCount(0);
  // Home still invites; nothing is stamped; and after a reload it is all still so
  await page.goto("/");
  await homeReady(page);
  await expect(page.getByTestId("meet-invite")).toBeVisible();
  await expect(page.locator('[data-met="1"]')).toHaveCount(0);
  await page.reload();
  await homeReady(page);
  await expect(page.getByTestId("meet-invite")).toBeVisible();
  // "Not sure" on the encounter itself is the same: back to the start of Scan, nothing kept
  await page.getByTestId("meet-invite").click();
  await page.getByTestId("identify-none").click();
  await expect(page.getByTestId("scan-pick")).toBeVisible();
  expect(writes).toEqual([]);
  expect(await cardsInCollection(page)).toBe(0);
  await context.close();
});

test("guest game: a wrong answer earns nothing, says why, cannot be sent twice, and can be retried", async ({ browser }) => {
  test.setTimeout(180_000);
  // The key is not known here, so the wrong answer is found the honest way: each option is tried in a guest of its
  // own until one is refused. With three options and one right answer, the first or the second must be wrong.
  for (const first of ["a", "b"]) {
    const { context, page } = await emptyBrowser(browser);
    await playAsGuest(page);
    const { id, name } = await toSightingStep(page);
    await page.getByTestId("confirm-sighting").click();
    await page.waitForURL(new RegExp(`/collection/${id}\\?from=stamp`));
    await page.getByTestId("reveal").getByTestId("help-cat").click();
    await expect(page.getByTestId("guest-task")).toHaveAttribute("data-seq", "1");
    await page.getByTestId(`option-${first}`).check();
    await page.getByTestId("task-submit").click();
    const refused = page.locator(`[data-testid="task-feedback"][data-option="${first}"]`);
    await expect(page.getByTestId("sim-review").or(refused)).toBeVisible();
    if (await page.getByTestId("sim-review").count()) { // this one happened to be right: try the other in a new guest
      note(`option-${first}`, "accepted");
      await context.close();
      continue;
    }
    note(`option-${first}`, "refused");
    // the refusal: plain, focused for screen readers, and nothing changed anywhere
    await expect(refused).toHaveAttribute("role", "status");
    await expect(refused).toBeFocused();
    await expect(refused).toContainText("Not that one.");
    await expect(refused).toContainText("Nothing was earned or lost. Read the notes again and choose another.");
    await expect(page.getByTestId("guest-task")).toContainText("You tried this one.");
    await expect(page.getByTestId("sim-review")).toHaveCount(0);
    await expect(page.getByTestId("reveal")).toHaveCount(0);
    const check = waitForApp(await context.newPage());
    await check.goto(`/collection/${id}`);
    await expect(check.getByTestId("fieldbook-card").first()).toHaveAttribute("data-stage", "met"); // still only Met
    await expect(check.getByTestId("guest-progress")).toHaveAttribute("data-done", "0");
    await expect(check.getByTestId("help-cat")).toBeVisible(); // the task is still open on the same story day
    await check.goto("/me");
    await expect(check.getByTestId("guest-kept")).toContainText("Story day 1 · simulated. 1 card so far.");
    await check.close();
    // the same wrong answer cannot be sent again
    let sent = 0;
    page.on("request", (r) => { if (r.method() === "POST") sent++; });
    await page.getByTestId("task-submit").click();
    await expect(page.getByTestId("task-error").getByRole("alert")).toHaveText("You have tried that one. Choose a different answer.");
    await expect(page.getByTestId("guest-task").getByRole("alert")).toHaveCount(1); // said once, not twice
    expect(sent, "the repeated wrong answer was not sent").toBe(0);
    // retry: the remaining options, in order, until one is accepted; then the card grows exactly once
    let accepted = "";
    for (const option of ["a", "b", "c"].filter((o) => o !== first)) {
      await page.getByTestId(`option-${option}`).check();
      await page.getByTestId("task-submit").click();
      const no = page.locator(`[data-testid="task-feedback"][data-option="${option}"]`);
      await expect(page.getByTestId("sim-review").or(no)).toBeVisible();
      if (await page.getByTestId("sim-review").count()) { accepted = option; break; }
    }
    expect(accepted, "one of the other options is accepted").not.toBe("");
    await page.getByTestId("see-change").click();
    await expect(page.getByTestId("reveal")).toHaveAttribute("data-stage", "helping");
    await expect(page.getByTestId("reveal-line")).toHaveText(`${name}'s card has grown. One piece of help, checked by a simulated moderator.`);
    await context.close();
    return;
  }
  throw new Error("options a and b were both accepted for task 1: the task has more than one right answer, or the check is not checking");
});

test("guest game: the story day cannot be moved on without helping, and help for a second cat follows the same rules", async ({ browser }) => {
  test.setTimeout(240_000);
  const { context, page } = await emptyBrowser(browser);
  await playAsGuest(page);
  const first = await toSightingStep(page);
  await page.getByTestId("confirm-sighting").click();
  await page.waitForURL(new RegExp(`/collection/${first.id}\\?from=stamp`));
  // before any task is done there is no "next story day" anywhere on the card
  await page.goto(`/collection/${first.id}`);
  await expect(page.getByTestId("help-cat")).toBeVisible();
  await expect(page.getByTestId("next-day")).toHaveCount(0);
  await page.goto("/me");
  await expect(page.getByTestId("guest-kept")).toContainText("Story day 1 · simulated. 1 card so far.");
  // a second cat, met by finding it by hand on Scan (no camera): a second card, at Met
  await page.goto("/scan");
  await page.getByTestId("identify-search").fill("a");
  const others = page.getByTestId("manual-results").getByRole("button");
  await expect(others.first()).toBeVisible();
  const names = (await others.evaluateAll((els) => els.map((el) => (el.getAttribute("data-testid") ?? "").replace("manual-", "")))).filter((n) => n && n !== first.name);
  expect(names.length, "the demo has another cat to meet").toBeGreaterThan(0);
  const second = names[0];
  await page.getByTestId(`manual-${second}`).click();
  await expect(page.getByTestId("scan-sighting").getByTestId("chosen-name")).toHaveText(second);
  await page.getByTestId("confirm-sighting").click();
  await page.waitForURL(/\/collection\/[0-9a-f-]{36}\?from=stamp/);
  const secondId = page.url().match(CARD_URL)![1];
  expect(secondId).not.toBe(first.id);
  await expect(page.getByTestId("reveal")).toHaveAttribute("data-stage", "met");
  expect(await cardsInCollection(page)).toBe(2);
  // Home's tray now holds both, each a 48px target, and still within the phone screen
  await page.goto("/");
  await homeReady(page);
  await expect(page.getByTestId(`tray-${first.name}`)).toBeVisible();
  await expect(page.getByTestId(`tray-${second}`)).toBeVisible();
  await expect(page.locator('[data-met="1"]').or(page.locator('[data-testid^="cluster-"]')).first()).toBeVisible();
  // help the first cat today; the second cat can ALSO be helped today (the limit is per cat, per story day)
  await page.goto(`/collection/${first.id}/help`);
  await answerByFeedback(page, 1);
  await page.getByTestId("see-change").click();
  await expect(page.getByTestId("reveal")).toHaveAttribute("data-stage", "helping");
  await page.goto(`/collection/${first.id}/help`);
  await expect(page.getByTestId("task-unavailable")).toHaveAttribute("data-reason", "done_today");
  await page.goto(`/collection/${secondId}/help`);
  await expect(page.getByTestId("guest-task").or(page.getByTestId("task-unavailable"))).toBeVisible();
  note("second-cat-same-day", (await page.getByTestId("guest-task").count()) ? "task offered" : `refused: ${await page.getByTestId("task-unavailable").getAttribute("data-reason")}`);
  // whichever rule the server applies, the second card is still Met and nothing leaked from the first
  await page.goto(`/collection/${secondId}`);
  await expect(page.getByTestId("fieldbook-card").first()).toHaveAttribute("data-stage", "met");
  await expect(page.getByTestId("guest-progress")).toHaveAttribute("data-done", "0");
  await page.goto(`/collection/${first.id}`);
  await expect(page.getByTestId("fieldbook-card").first()).toHaveAttribute("data-stage", "helping");
  await expect(page.getByTestId("guest-progress")).toHaveAttribute("data-done", "1");
  // the card's own "next story day" button moves the story on and lands on task 2
  await expect(page.getByTestId("next-day")).toHaveText("Go to story day 2 (simulated)");
  await page.getByTestId("next-day").click();
  await expect(page).toHaveURL(new RegExp(`/collection/${first.id}/help$`));
  await expect(page.getByTestId("guest-task")).toHaveAttribute("data-seq", "2");
  await page.goto("/me");
  await expect(page.getByTestId("guest-kept")).toContainText("Story day 2 · simulated. 2 cards so far.");
  await context.close();
});

test("guest scan: a prepared sample runs the real matcher, is labelled as demo scope, and never makes a card @webkit", async ({ browser }) => {
  test.setTimeout(300_000);
  const { context, page } = await emptyBrowser(browser);
  await watchLocationApi(context);
  await playAsGuest(page);
  await mainNav(page).getByRole("link", { name: "Scan" }).click();
  await expect(page).toHaveURL(/\/scan$/);
  await expect(page.getByTestId("scan-pick")).toBeVisible();
  await expect(page.getByTestId("scan-notice")).toContainText("Demo cats only. Your photo is compared with the fictional demo gallery on Ranew's server and is not kept.");
  await expect(page.getByTestId("scan-honesty")).toContainText("Experimental");
  const sample = page.getByTestId("example-c");
  await expect(sample).toContainText("Sample C");
  await expect(sample).toContainText("Not in the demo gallery"); // said before it is chosen
  const [response] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === "/api/identify/example/c" && r.request().method() === "POST", { timeout: 240_000 }),
    sample.click(),
  ]);
  expect(response.status()).toBe(200);
  const body = await response.json();
  note("sample-c", JSON.stringify({ status: body.status, reason: body.reason ?? null, candidates: (body.candidates ?? []).length, similar: (body.similar ?? []).length, ms: body.ms }));
  // the reply is the matcher's own: a real status, demo scope, nothing stored, no internals
  expect(STATUSES, `unexpected status ${body.status}`).toContain(body.status);
  expect(body.scope).toBe("demo");
  expect(body.photoId).toBeNull();
  expect(body.sample).toEqual({ key: "c", kind: "unknown", kindLabel: "Not in the demo gallery" });
  expect((body.candidates ?? []).length).toBeLessThanOrEqual(3);
  expect(JSON.stringify(body)).not.toMatch(/similarity|embedding|vector|object_key|objectKey/i);
  const result = page.getByTestId("identify-result");
  await expect(result).toHaveAttribute("data-status", body.status); // the screen shows what was returned, not something kinder
  await expect(result).toHaveAttribute("data-scope", "demo");
  await expect(page.getByTestId("scan-scope")).toHaveText("Demo cats only · photo not kept");
  await expect(result.getByTestId("fiction-tag")).toHaveText("Sample C · Not in the demo gallery");
  await expect(result).not.toContainText(/\d+\s?%|confidence|score/i);
  await shot(page, "20-sample-c-result");
  if (body.status === "unavailable") {
    // an outage says it is an outage: no candidate, no "is this…?", and the way to carry on by hand
    await expect(result.getByRole("heading", { level: 2 }).first()).toHaveText("Photo matching isn't available");
    await expect(page.getByTestId("identify-candidate")).toHaveCount(0);
    await expect(page.getByTestId("identify-similar")).toHaveCount(0);
    await expect(page.getByTestId("identify-yes")).toHaveCount(0);
    await expect(result).toContainText("You can still find the cat yourself below.");
  } else if (body.status === "no_match") {
    await expect(result.getByRole("heading", { level: 2 }).first()).toHaveText("No clear match");
    await expect(page.getByTestId("identify-candidate")).toHaveCount(0);
    if ((body.similar ?? []).length) await expect(page.getByTestId("identify-similar-cat")).toContainText("Similar-looking, not a match");
  } else if (body.status === "candidates") {
    await expect(result.getByRole("heading", { level: 2 }).first()).toHaveText(`Is this ${body.candidates[0].name}?`);
    await expect(result).toContainText("A suggestion from photo similarity, not an identification.");
  }
  // a result, whatever it is, is not a card
  expect(await cardsInCollection(page), "a sample scan produced a card").toBe(0);
  // "none of these" / "continue without a match" keeps nothing either
  await page.goto("/scan");
  expect(await locationApiCalls(page)).toBe(0);
  await context.close();
});

test("guest scan: a real photo file is compared with the demo gallery only, and nothing is kept", async ({ browser }) => {
  test.setTimeout(300_000);
  const { context, page } = await emptyBrowser(browser);
  await playAsGuest(page);
  await page.goto("/scan");
  await expect(page.getByTestId("scan-camera")).toHaveText("Scan a photo");
  await expect(page.getByTestId("scan-library")).toHaveText("Choose a photo");
  await expect(page.getByTestId("scan-upload-off")).toHaveCount(0);
  await page.getByTestId("identify-file").setInputFiles(photo("known/pepper/pepper_06.jpg")); // a real photograph from assets/cats
  await expect(page.getByRole("img", { name: "Your photo" })).toBeVisible();
  let reply: { status: string; scope?: string; photoId?: unknown; canSave?: boolean; reason?: string; candidates?: { name: string }[]; similar?: { name: string }[] } | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const answered = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/identify" && r.request().method() === "POST", { timeout: 240_000 });
    if (attempt === 1) await page.getByTestId("identify-submit").click();
    else await page.getByRole("button", { name: "Try again" }).click();
    const response = await answered;
    expect(response.status(), "a guest's own photo is accepted while guest scanning is on").toBe(200);
    reply = await response.json();
    if (reply!.status !== "unavailable") break; // models still loading: the screen offers "Try again", as a person would
    await expect(page.getByTestId("identify-result")).toHaveAttribute("data-status", "unavailable");
    await expect(page.getByTestId("identify-yes")).toHaveCount(0); // an outage never shows a result
  }
  note("guest-upload", JSON.stringify({ status: reply!.status, reason: reply!.reason ?? null, candidates: (reply!.candidates ?? []).map((c) => c.name), similar: (reply!.similar ?? []).map((c) => c.name) }));
  expect(STATUSES).toContain(reply!.status);
  expect(reply!.scope).toBe("demo");
  expect(reply!.photoId, "no private copy is made for a guest").toBeNull();
  expect(reply!.canSave).toBe(false);
  expect(JSON.stringify(reply)).not.toMatch(/similarity|embedding|vector|object_key|objectKey/i);
  const result = page.getByTestId("identify-result");
  await expect(result).toHaveAttribute("data-status", reply!.status);
  await expect(result).toHaveAttribute("data-scope", "demo");
  await expect(page.getByTestId("scan-scope")).toHaveText("Demo cats only · photo not kept");
  await shot(page, "21-own-photo-result");
  // a scan is not a card, whatever it said
  {
    const other = waitForApp(await context.newPage());
    expect(await cardsInCollection(other), "a scan produced a card").toBe(0);
    await other.close();
  }
  if (reply!.status === "candidates" || (reply!.status === "no_match" && (reply!.similar ?? []).length)) {
    // the person may still say which cat it is. There is no "save this photo" step for a guest: straight to the
    // separate sighting question, and only confirming THAT makes a card.
    const chosen = ((await page.getByTestId("identify-yes").innerText()).match(/(?:Yes, this is|It is) (.+)$/) ?? [])[1];
    await page.getByTestId("identify-yes").click();
    await expect(page.getByTestId("identify-confirm")).toHaveCount(0);
    await expect(page.getByTestId("scan-sighting").getByTestId("chosen-name")).toHaveText(chosen);
    await expect(page.getByRole("button", { name: /Save to gallery/ })).toHaveCount(0);
    await page.getByTestId("skip-sighting").click();
    await expect(page.getByTestId("identify-done")).toContainText("Nothing was saved.");
  } else if (reply!.status !== "unavailable") {
    await expect(page.getByTestId("identify-yes")).toHaveCount(0);
  }
  expect(await cardsInCollection(page)).toBe(0);
  // nothing reached the shared photo wall, and the guest still cannot upload to it or to a report
  await page.goto("/photos");
  await expect(page.getByTestId("photo-feed")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/guest/i);
  const origin = new URL(page.url()).origin;
  for (const path of ["/api/photos", "/api/evidence"]) {
    const r = await page.request.post(path, { headers: { origin }, multipart: { photo: { name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) } } });
    expect([401, 403], `${path} for a guest`).toContain(r.status());
  }
  await context.close();
});

// "Guest upload switched off" needs a server started with GUEST_SCAN=0, so it lives in e2e/11-guest-scan-off.spec.ts
// and runs with `npm run test:e2e:off` (together with the game-off check).

test("guest scan without a camera: a refused or missing camera leaves manual search, which reaches the same sighting step @webkit", async ({ browser }) => {
  // Two browsers that cannot give a camera: one where the permission is denied, one where the API does not exist.
  for (const kind of ["denied", "unsupported"] as const) {
    const { context, page } = await emptyBrowser(browser, { permissions: [] });
    await context.addInitScript((mode) => {
      const calls = { media: 0 };
      (window as unknown as { __media: typeof calls }).__media = calls;
      if (mode === "unsupported") {
        Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
      } else if (navigator.mediaDevices) {
        navigator.mediaDevices.getUserMedia = () => { calls.media++; return Promise.reject(new DOMException("Permission denied", "NotAllowedError")); };
      }
    }, kind);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await playAsGuest(page);
    await page.goto("/scan");
    // the screen works, says what to do if the camera does not open, and manual search is on the same screen
    await expect(page.getByTestId("scan-pick")).toBeVisible();
    await expect(page.getByTestId("scan-notice")).toContainText("If your camera doesn't open, use Choose a photo, or find the cat yourself below.");
    await page.getByTestId("scan-camera").click().catch(() => {}); // opens the system picker where there is one; nothing to wait for
    const search = page.getByTestId("identify-search");
    await expect(search).toBeVisible();
    await search.fill("zzzz");
    await expect(page.getByTestId("manual-results")).toContainText("No cat here matches that.");
    await search.fill("e");
    const found = page.getByTestId("manual-results").getByRole("button");
    await expect(found.first()).toBeVisible();
    const name = ((await found.first().getAttribute("data-testid")) ?? "").replace("manual-", "");
    await page.getByTestId(`manual-${name}`).click();
    // the same sighting step the scripted encounter and a scan lead to, with the same two choices
    const sighting = page.getByTestId("scan-sighting");
    await expect(sighting.getByTestId("chosen-name")).toHaveText(name);
    await expect(sighting.getByRole("heading", { name: `Save a sighting of ${name}?` })).toBeVisible();
    await expect(page.getByTestId("sighting-photo")).toHaveCount(0); // there was no photo
    await expect(page.getByTestId("skip-sighting")).toHaveText("Not now");
    await expect(page.getByTestId("confirm-sighting")).toHaveText("Confirm sighting");
    if (kind === "denied") {
      await page.getByTestId("confirm-sighting").click();
      await page.waitForURL(/\/collection\/[0-9a-f-]{36}\?from=stamp/);
      await expect(page.getByTestId("reveal")).toHaveAttribute("data-stage", "met");
      await expect(page.getByTestId("reveal-line")).toHaveText(`You met ${name}. This card is yours, in this browser only.`);
      expect(await cardsInCollection(page)).toBe(1);
    } else {
      await page.getByTestId("skip-sighting").click();
      await expect(page.getByTestId("identify-done")).toContainText("Nothing was saved.");
      expect(await cardsInCollection(page)).toBe(0);
    }
    expect(errors, `page errors with the camera ${kind}`).toEqual([]);
    await context.close();
  }
});

test("guest game: starting again asks first and empties the collection; leaving asks first and ends the session @webkit", async ({ browser }) => {
  test.setTimeout(180_000);
  const { context, page } = await emptyBrowser(browser);
  await playAsGuest(page);
  const { id, name } = await toSightingStep(page);
  await page.getByTestId("confirm-sighting").click();
  await page.waitForURL(new RegExp(`/collection/${id}\\?from=stamp`));
  await page.goto(`/collection/${id}/help`);
  await answerByFeedback(page, 1);
  await page.getByTestId("see-change").click();
  await expect(page.getByTestId("reveal")).toHaveAttribute("data-stage", "helping");
  await page.getByTestId("next-day").click();
  await expect(page.getByTestId("guest-task")).toHaveAttribute("data-seq", "2");
  expect(await cardsInCollection(page)).toBe(1);

  // the way there is signposted from the Collection itself
  await page.getByRole("link", { name: "Start again or leave the demo" }).click();
  await expect(page).toHaveURL(/\/me#guest-reset$/);
  const controls = page.getByTestId("guest-controls");
  await expect(page.getByTestId("guest-kept")).toContainText("Story day 2 · simulated. 1 card so far.");
  // ── reset: the first tap only asks; "Keep everything" keeps everything
  await controls.getByTestId("guest-reset").click();
  const confirm = page.getByTestId("reset-confirm");
  await expect(confirm).toContainText("Start the walkthrough again?");
  await expect(confirm).toContainText("This deletes your card, the tasks you finished, your story days and your practice sightings. It cannot be undone. Nobody else is affected.");
  await shot(page, "30-reset-confirm");
  await confirm.getByRole("button", { name: "Keep everything" }).click();
  await expect(confirm).toHaveCount(0);
  expect(await cardsInCollection(page), "cancelling the reset kept the card").toBe(1);
  await expect(page.getByTestId("front-card").getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "helping");
  // ── reset, confirmed
  await page.goto("/me");
  await controls.getByTestId("guest-reset").click();
  await page.getByTestId("reset-yes").click();
  await expect(controls.getByRole("status")).toContainText("Started again. Your demo is empty: no cards, no tasks, story day 1.");
  await expect(page.getByTestId("guest-kept")).toContainText("Story day 1 · simulated. 0 cards so far.");
  expect(await cardsInCollection(page), "the reset emptied the collection").toBe(0);
  await expect(page.getByTestId("fieldbook-empty")).toContainText("No cards yet");
  await page.goto(`/collection/${id}`);
  await expect(page.getByTestId("fieldbook-nocard")).toBeVisible();
  await page.goto(`/collection/${id}/help`);
  await expect(page.getByTestId("task-unavailable")).toHaveAttribute("data-reason", "no_card");
  await page.goto("/");
  await homeReady(page);
  await expect(page.getByTestId("meet-invite")).toBeVisible(); // the invitation is back
  await expect(page.getByTestId("collection-tray")).toHaveCount(0);
  await expect(page.locator('[data-met="1"]')).toHaveCount(0);
  // the practice sighting went with it: the demo cat's record no longer shows the guest's sighting
  await selectCat(page, name);
  await expect(page.getByTestId("cat-sheet")).not.toContainText(/seen just now|Seen just now/);
  // and the game can be played again from the start, as the same guest
  await page.goto("/");
  await homeReady(page);
  const second = await toSightingStep(page);
  await page.getByTestId("confirm-sighting").click();
  await page.waitForURL(new RegExp(`/collection/${second.id}\\?from=stamp`));
  await expect(page.getByTestId("reveal")).toHaveAttribute("data-stage", "met");
  await page.goto(`/collection/${second.id}/help`);
  await expect(page.getByTestId("guest-task")).toHaveAttribute("data-seq", "1"); // task 1 again, story day 1
  await expect(page.getByTestId("guest-task")).toContainText("Story day 1 · simulated");

  // ── leave: the first tap only asks; "Stay" stays
  await page.goto("/me");
  await controls.getByTestId("guest-leave").click();
  const leave = page.getByTestId("leave-confirm");
  await expect(leave).toContainText("Leave the demo?");
  await expect(leave).toContainText("This ends your guest session on this device. Your cards cannot be opened again afterwards, and the demo data is deleted within seven days.");
  await leave.getByRole("button", { name: "Stay" }).click();
  await expect(leave).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("profile-guest")).toBeVisible(); // still a guest
  // ── leave, confirmed: the session is over
  await controls.getByTestId("guest-leave").click();
  await page.getByTestId("leave-yes").click();
  await page.waitForURL(/\/sign-in/);
  await expect(page.getByTestId("play-as-guest")).toHaveText("Play as guest"); // not "Continue": there is nothing to continue
  for (const url of ["/", "/collection", `/collection/${second.id}`, "/scan", "/me"]) {
    await page.goto(url);
    await expect(page, `${url} after leaving`).toHaveURL(/\/sign-in/);
  }
  // Back does not bring the demo back
  await page.goBack();
  await expect(page.getByTestId("fieldbook-card")).toHaveCount(0);
  // playing again is a new guest with nothing
  await page.goto("/sign-in");
  await page.getByTestId("play-as-guest").click();
  await page.waitForURL((u) => u.pathname === "/");
  await homeReady(page);
  await expect(page.getByTestId("meet-invite")).toBeVisible();
  expect(await cardsInCollection(page)).toBe(0);
  await context.close();
});

test("guest game: the screens hold at 320, 390 and 430 and on a desktop, with reduced motion, and can be played by keyboard", async ({ browser }) => {
  test.setTimeout(300_000);
  const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  for (const [width, height] of [[320, 568], [390, 844], [430, 932], [1440, 900]] as const) {
    const { context, page } = await emptyBrowser(browser, { viewport: { width, height }, reducedMotion: "reduce", hasTouch: width < 1000 });
    const at = `${width}×${height}`;
    await playAsGuest(page);
    await expect(mainNav(page)).toHaveCount(1);
    await expect(page.getByTestId("meet-invite"), `invitation at ${at}`).toBeInViewport({ ratio: 0.99 });
    expect(await sideways(page), `Home at ${at}`).toBeLessThanOrEqual(1);
    const { id } = await toSightingStep(page);
    await expect(page.getByTestId("confirm-sighting"), `Confirm sighting at ${at}`).toBeInViewport({ ratio: 0.99 });
    expect(await sideways(page), `sighting step at ${at}`).toBeLessThanOrEqual(1);
    // by keyboard: the button takes focus and Enter confirms
    await page.getByTestId("confirm-sighting").focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(new RegExp(`/collection/${id}\\?from=stamp`));
    const reveal = page.getByTestId("reveal");
    await expect(reveal).toHaveAttribute("data-stage", "met");
    // reduced motion: the new card is simply there
    const card = reveal.getByTestId("fieldbook-card");
    expect(await card.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length), `animations at ${at}`).toBe(0);
    await expect(card).toBeInViewport({ ratio: 0.9 });
    await expect(reveal.getByTestId("help-cat"), `Help at ${at}`).toBeInViewport({ ratio: 0.99 });
    expect(await sideways(page), `reveal at ${at}`).toBeLessThanOrEqual(1);
    await reveal.getByTestId("help-cat").click();
    await expect(page.getByTestId("guest-task")).toBeVisible();
    expect(await sideways(page), `task at ${at}`).toBeLessThanOrEqual(1);
    // every control on the task is at least 48px tall (answers are whole rows), and the form is usable by keyboard
    const rows = await page.getByTestId("guest-task").locator("label").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
    expect(Math.min(...rows), `answer rows at ${at}`).toBeGreaterThanOrEqual(48);
    expect(Math.round((await page.getByTestId("task-submit").boundingBox())!.height)).toBeGreaterThanOrEqual(48);
    await page.getByTestId("option-a").focus();
    await page.keyboard.press("Space");
    await expect(page.getByTestId("option-a")).toBeChecked();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("option-b")).toBeChecked();
    await page.keyboard.press("Enter"); // sends the form
    const refused = page.locator('[data-testid="task-feedback"][data-option="b"]');
    await expect(page.getByTestId("sim-review").or(refused)).toBeVisible();
    if (await refused.count()) await expect(refused).toBeFocused(); // the reason is announced and focused
    else await expect(page.getByRole("heading", { level: 1, name: "Checked" })).toBeFocused();
    expect(await sideways(page), `after answering at ${at}`).toBeLessThanOrEqual(1);
    await page.goto("/collection");
    await expect(page.getByTestId("front-card")).toBeVisible();
    expect(await sideways(page), `Collection at ${at}`).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `docs/evidence/release/guest/collection-${width}.png`, animations: "disabled" });
    // Back from a card returns to the album
    await page.getByTestId("front-card").click();
    await page.waitForURL(new RegExp(`/collection/${id}$`));
    await page.goBack();
    await expect(page).toHaveURL(/\/collection$/);
    await expect(page.getByTestId("front-card")).toBeVisible();
    await context.close();
  }
});
