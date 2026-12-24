// Ranew Fieldbook in a real browser, with two signed-in people at once: the neighbour who does a request and
// the moderator who confirms it. NOT YET RUN: written against the seeded demo (scripts/lib/seed-fieldbook.ts)
// and the screens under /me/fieldbook and /tasks. It needs seedFieldbook to be called from the demo seed, and the
// first-hello test also needs the care-save hook described in docs/fieldbook.md ("Wiring").
//
// The suite is stateful and ordered. This file runs after 00–05, which may already have saved sightings
// (01-core has Chitra see Ginger), so the first-hello test uses Ben and checks what the album says first
// instead of assuming a clean slate.
import { mkdirSync } from "node:fs";
import { expect, test, guestSession, openCat, session, signIn } from "./helpers";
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

async function kayaCard(page: Page) {
  await page.goto("/me/fieldbook");
  await page.getByTestId("fieldbook-album").getByRole("link", { name: "Kaya's card" }).click();
  await page.waitForURL(/\/me\/fieldbook\/[0-9a-f-]{36}/);
  return page.getByTestId("fieldbook-card");
}

// Pictures of the real screens for people to review (docs/evidence/release/fieldbook). Fictional data only.
mkdirSync("docs/evidence/release/fieldbook", { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `docs/evidence/release/fieldbook/${name}-390.png`, fullPage: true, animations: "disabled" });

test("the weekly list is a plain sentence with a real list behind it", async ({ page }) => {
  await signIn(page, "Chitra");
  await page.goto("/me/fieldbook");
  const together = page.getByTestId("yishun-together");
  await expect(together.getByRole("heading", { name: "Yishun together" })).toBeVisible();
  const line = (await together.getByTestId("together-line").innerText()).trim();
  note("together-line", line);
  expect(line).toMatch(/^(\d+ of \d+ requests? on this week's list (is|are) done and checked\.|All \d+ requests on this week's list are done and checked\.|The one request on this week's list is done and checked\.|No requests were open when this week began\..*)$/);
  await expect(together).not.toContainText(/%|left|hurry|streak|points/i);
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
  // Aisha save a sighting of Kaya herself, in which case it rightly says Met; either way it is a helping hand.
  let card = await kayaCard(aisha.page);
  const kayaId = aisha.page.url().match(/fieldbook\/([0-9a-f-]{36})/)![1];
  await expect(card).toHaveAttribute("data-stage", "helping");
  const base = await card.getAttribute("data-base");
  note("kaya-card-base", String(base));
  await expect(card.getByTestId("fieldbook-chapter")).toHaveText(base === "met" ? "A helping hand" : "A helping hand · Introduced");
  await expect(aisha.page.getByTestId("fieldbook-why")).toBeVisible();
  await expect(aisha.page.getByTestId("fieldbook-history").locator('[data-kind="task_approved"][data-counted="true"]')).toHaveCount(2);
  await shot(aisha.page, "card-helping-hand");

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
  await expect(card.getByTestId("fieldbook-chapter")).toHaveText(base === "met" ? "Neighbourhood friend" : "Neighbourhood friend · Introduced");
  await expect(aisha.page.getByTestId("fieldbook-why")).toHaveText("A neighbour confirmed your help with Kaya's profile.");
  await expect(aisha.page.getByTestId("fieldbook-story")).toContainText(/calico/i);
  await expect(aisha.page.getByTestId("fieldbook-history").locator('[data-kind="task_approved"][data-counted="true"]')).toHaveCount(3);
  await shot(aisha.page, "card-neighbourhood-friend");
  await aisha.page.goto(requestUrl);
  await expect(aisha.page.getByTestId("task-confirmed")).toContainText("Mei confirmed your answer.");

  // Confirming someone's work earns the reviewer nothing: Mei's Kaya card is absent, or at most her own first hello.
  await mei.page.goto(`/me/fieldbook/${kayaId}`);
  const meiCard = mei.page.getByTestId("fieldbook-card");
  if (await meiCard.count()) await expect(meiCard).toHaveAttribute("data-stage", "met");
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
  await page.goto(`/me/fieldbook/${pepperId}`);
  const deviCard = page.getByTestId("fieldbook-card");
  if (await deviCard.count()) await expect(deviCard).toHaveAttribute("data-stage", "met");
  else await expect(page.getByTestId("fieldbook-nocard")).toBeVisible();
});

test("first hello: Ben's first saved sighting of Ginger stamps his card once, quietly", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, "Ben");
  await page.goto("/me/fieldbook");
  await expect(page.getByRole("heading", { name: "Fieldbook", level: 1 })).toBeVisible();
  // A cat Ben has not met yet. Earlier specs in the same run may have saved sightings as Ben, so Ginger is the
  // first choice, not an assumption: the stamp is always exercised on a real first sighting.
  let name = "";
  for (const candidate of ["Ginger", "Kaya", "Kopi", "Oreo", "Pepper", "Mochi"]) {
    if (!(await page.getByRole("link", { name: `${candidate}'s card` }).count())) { name = candidate; break; }
  }
  expect(name, "Ben has already met every demo cat, so a first sighting cannot be tested").not.toBe("");
  note("first-hello-cat", name);
  const already = false;

  const id = await openCat(page, name);
  await page.goto(`/cats/${id}/log`);
  await page.getByRole("button", { name: "Seen", exact: true }).click();
  await page.getByTestId("save-log").click();
  await expect(page).toHaveURL(new RegExp(`/cats/${id}\\?saved=`));

  const toast = page.getByTestId("stamp-toast");
  if (!already) {
    // Needs the care-save hook (docs/fieldbook.md, "Wiring"). Non-blocking: a polite status, not a dialog.
    await expect(toast).toBeVisible();
    await expect(toast).toHaveAttribute("role", "status");
    await expect(toast.getByText(`You met ${name}!`, { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(toast.getByRole("button", { name: "Dismiss" })).toBeVisible();
    await shot(page, "first-hello-stamp");
    await toast.getByRole("link", { name: "View card" }).click();
    await page.waitForURL(new RegExp(`/me/fieldbook/${id}`));
  } else {
    await expect(toast).toHaveCount(0);                                             // a repeat sighting is never celebrated
    await page.goto(`/me/fieldbook/${id}`);
  }
  const card = page.getByTestId("fieldbook-card");
  await expect(card).toHaveAttribute("data-base", "met");
  await shot(page, "card-met");
  await expect(card.getByTestId("fieldbook-chapter")).toContainText(/First hello|A helping hand|Neighbourhood friend/);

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

  // "That wasn't the cat I thought": Ben can take his own stamp off, in two steps.
  await page.goto(`/me/fieldbook/${id}`);
  await page.getByTestId("stamp-remove").click();
  await page.getByTestId("stamp-remove-confirm").click();
  await expect(page.getByTestId("fieldbook-history")).toContainText("You took your stamp off this card.");
});

test("hiding Fieldbook removes it for that member only, and care is unchanged", async ({ browser }) => {
  const chitra = await session(browser, "Chitra");
  const aisha = await session(browser, "Aisha");
  await chitra.page.goto("/me/fieldbook");
  await chitra.page.getByTestId("fieldbook-hide").click();
  await expect(chitra.page.getByRole("heading", { level: 1, name: "Fieldbook" })).toBeVisible();
  await expect(chitra.page.getByText("You've hidden Fieldbook.")).toBeVisible();
  await expect(chitra.page.getByTestId("yishun-together")).toHaveCount(0);
  // requests and care logging still work exactly as before
  await chitra.page.goto("/tasks");
  await expect(chitra.page.getByRole("heading", { level: 1, name: "Requests" })).toBeVisible();
  const id = await openCat(chitra.page, "Mochi");
  await chitra.page.goto(`/cats/${id}/log`);
  await expect(chitra.page.getByTestId("save-log")).toBeVisible();
  // someone else is unaffected
  await aisha.page.goto("/me/fieldbook");
  await expect(aisha.page.getByTestId("yishun-together")).toBeVisible();
  // and it comes back as it was
  await chitra.page.goto("/me/fieldbook");
  await chitra.page.getByTestId("fieldbook-hide").click();
  await expect(chitra.page.getByTestId("yishun-together")).toBeVisible();
  await chitra.context.close();
  await aisha.context.close();
});

test("a guest sees a labelled sample that saves nothing, and cannot reach requests", async ({ browser }) => {
  const guest = await guestSession(browser);
  const posts: string[] = [];
  guest.page.on("request", (r) => { if (r.method() !== "GET") posts.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  await guest.page.goto("/me/fieldbook");
  const sample = guest.page.getByTestId("sample-replay");
  await expect(sample.getByTestId("sample-label")).toHaveText("Sample — not saved");
  await shot(guest.page, "guest-sample");
  await expect(sample.getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "met");
  await sample.getByRole("button", { name: "A helping hand" }).click();
  await expect(sample.getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "helping");
  await sample.getByRole("button", { name: "Neighbourhood friend" }).click();
  await expect(sample.getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "friend");
  expect(posts, "the sample must not write anything").toEqual([]);
  await expect(guest.page.getByTestId("yishun-together")).toHaveCount(0);
  await guest.page.reload();
  await expect(guest.page.getByTestId("sample-replay").getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "met"); // nothing was kept
  await guest.page.goto("/tasks");
  await expect(guest.page.getByTestId("task-row")).toHaveCount(0);
  await guest.context.close();
});

test("reduced motion: the card is simply there, with no animation running @webkit", async ({ browser }) => {
  const s = await session(browser, "Aisha", { reducedMotion: "reduce" });
  await s.page.goto("/me/fieldbook");
  await s.page.getByTestId("fieldbook-album").getByRole("link").first().click();
  await s.page.waitForURL(/\/me\/fieldbook\/[0-9a-f-]{36}/); // the album (several cards) has given way to one card's page
  const card = s.page.getByTestId("fieldbook-card");
  await expect(card).toBeVisible();
  const running = await card.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length);
  expect(running).toBe(0);
  await s.context.close();
});
