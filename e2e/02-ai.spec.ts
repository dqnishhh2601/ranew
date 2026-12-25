// Gate 2 in a real browser, against the REAL local models (no stubs): speech-to-text, image detection and
// embedding, and the small language model. Where a feature may legitimately fall back (model too slow or its
// output rejected), the test records which path ran instead of pretending the AI path succeeded.
import { mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, mainNav, test, waitForApp, openCat, photo, session, signIn } from "./helpers";

mkdirSync("docs/evidence/release/final", { recursive: true });

const note = (type: string, description: string) => test.info().annotations.push({ type, description });
/** Writing help from the language model is off in the default profile; `E2E_AI_WRITING=1` runs the opt-in profile. */
const WRITING = process.env.E2E_AI_WRITING === "1";

test("typed smart log: a draft to confirm, with the concern offered separately", async ({ page }) => {
  await signIn(page, "Aisha");
  await page.goto("/log");
  await page.locator("#smart-text").fill("Fed Mochi half a can, she's limping");
  await page.getByTestId("smart-draft").click();
  await expect(page.getByTestId("smart-cat")).toHaveText("Mochi");
  await expect(page.getByTestId("smart-actions")).toContainText("Fed");
  await expect(page.getByTestId("smart-actions")).toContainText("½ can");
  await expect(page.getByTestId("smart-note")).toContainText("limping");
  await expect(page.getByTestId("follow-up-offer")).toContainText("limping");
  // "she's limping" is something the writer observed, so "I saw Mochi" is pre-filled — and shown for review
  await expect(page.getByRole("button", { name: "Yes, I saw Mochi" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("log-review")).toContainText("saw Mochi");
  // the follow-up is an offer: not ticked unless the person ticks it
  await expect(page.getByRole("checkbox", { name: "Ask a neighbour to follow up" })).not.toBeChecked();
  await page.getByTestId("save-log").click();
  await expect(page).toHaveURL(/\/cats\/[0-9a-f-]{36}\?saved=1$/); // no follow-up was opened because it was not ticked
  await expect(page.getByRole("link", { name: /Aisha fed/ }).first()).toBeVisible();
});

test("typed smart log: when the words do not say whether the cat was seen, the person must choose", async ({ page }) => {
  await signIn(page, "Aisha");
  await page.goto("/log");
  await page.locator("#smart-text").fill("Left one pouch out for Kaya");
  await page.getByTestId("smart-draft").click();
  await expect(page.getByTestId("smart-cat")).toHaveText("Kaya");
  await expect(page.getByTestId("smart-actions")).toContainText("Fed");
  await expect(page.getByText("Your words didn't say — please choose one.")).toBeVisible();
  await expect(page.getByTestId("save-log")).toBeDisabled();
  await page.getByRole("button", { name: "No, didn't see" }).click();
  await expect(page.getByTestId("save-log")).toBeEnabled();
});

test("negation, plans and questions produce nothing to save", async ({ page }) => {
  await signIn(page, "Aisha");
  for (const text of ["Didn't feed Oreo today, the bowl was still full", "I'll feed Kopi after work", "Should I give Ginger more water?"]) {
    await page.goto("/log");
    await page.locator("#smart-text").fill(text);
    await page.getByTestId("smart-draft").click();
    await expect(page.getByTestId("smart-understood"), text).toBeVisible();
    await expect(page.getByTestId("smart-actions"), text).toContainText(/Nothing/);
    // the manual form is offered underneath with nothing chosen, so nothing can be saved by accident
    for (const name of ["Fed", "Water", "Seen"]) await expect(page.getByRole("button", { name, exact: true }), text).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("save-log"), text).toBeDisabled();
    await expect(page.getByText("Nothing to save from that"), text).toBeVisible();
  }
});

test("an unknown or ambiguous cat is asked about, never guessed", async ({ page }) => {
  await signIn(page, "Aisha");
  await page.goto("/log");
  await page.locator("#smart-text").fill("Fed the grey one a pouch");
  await page.getByTestId("smart-draft").click();
  await expect(page.getByTestId("smart-cat")).toContainText("Choose below");
  await expect(page.getByTestId("smart-pick-cat")).toBeVisible();
});

test("voice: a spoken note is transcribed by the local speech model into an editable draft", async ({ browser }) => {
  test.setTimeout(240_000);
  const s = await session(browser, "Chitra", { permissions: ["microphone"] });
  await s.page.goto("/log");
  const box = s.page.locator("#smart-text");
  // A person whose first note meets "the speech model is still starting" tries once more; so does this test,
  // and it records how many attempts the real model needed.
  let attempts = 0;
  for (; attempts < 3 && !(await box.inputValue()); ) {
    attempts++;
    await s.page.getByTestId("voice-button").click();
    await expect(s.page.getByTestId("voice-button")).toHaveText(/Stop/);
    await s.page.waitForTimeout(6500); // the fixture says: "Fed Mochi half a can. She is limping."
    await s.page.getByTestId("voice-button").click();
    await expect(s.page.getByTestId("voice-button")).toHaveText(/Speak/, { timeout: 60_000 }); // transcription finished, one way or the other
  }
  note("voice-attempts", String(attempts));
  await expect(box).toHaveValue(/\w+/);
  const shown = await box.inputValue();
  note("transcript-shown", shown);
  // The real speech model does not know the cats' names (fed straight from the file it writes "Fedmachi" for
  // "Fed Mochi"; see docs/evidence/voice-eval.json). The app snaps a near-miss onto a name this neighbourhood uses
  // and says so. What must hold: the speaker's words arrived, and any name correction is shown, not silent.
  expect(shown.toLowerCase()).toMatch(/fed/);
  expect(shown.toLowerCase()).toMatch(/limping/);
  const notice = (await s.page.getByText(/Here's what we heard/).innerText()).replace(/\s+/g, " ");
  note("transcript-notice", notice);
  note("name-corrected", String(/We read/.test(notice)));
  note("transcript-matches-spoken", String(/fed mochi half a can/i.test(shown)));
  // the transcript is only text in a box: nothing has been saved, and the person can correct it first
  await expect(s.page.getByTestId("smart-understood")).toHaveCount(0);
  // draft straight from what was heard, without retyping it
  await s.page.getByTestId("smart-draft").click();
  await expect(s.page.getByTestId("smart-understood")).toBeVisible();
  note("draft-cat-from-voice", (await s.page.getByTestId("smart-cat").innerText().catch(() => "")) || "(none — the person would pick the cat)");
  await s.context.close();
});

test("microphone denied: a plain explanation, and typing still works", async ({ browser }) => {
  // no fake-UI auto-accept here: this context has no microphone permission
  const context = await browser.newContext({ permissions: [] });
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
  });
  const page = waitForApp(await context.newPage());
  await signIn(page, "Chitra");
  await page.goto("/log");
  await page.getByTestId("voice-button").click();
  await expect(page.getByText(/Microphone access is off for Ranew/)).toBeVisible();
  await page.locator("#smart-text").fill("Saw Kaya by the planter");
  await page.getByTestId("smart-draft").click();
  await expect(page.getByTestId("smart-cat")).toHaveText("Kaya");
  await context.close();
});

/** Scan as a caretaker: choose a file, look at it, ask for possible matches, and wait for the answer (tapping "Try again" if the models were still loading). */
async function scan(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }): Promise<{ status: string; attempts: number }> {
  await page.goto("/scan");
  await expect(page.getByTestId("scan-pick")).toBeVisible();
  await page.getByTestId("identify-file").setInputFiles(file);
  // the person sees their own photo before anything is sent
  await expect(page.getByRole("img", { name: "Your photo" })).toBeVisible();
  await page.getByTestId("identify-submit").click();
  const result = page.getByTestId("identify-result");
  await expect(result).toBeVisible({ timeout: 240_000 });
  // If the image models were still loading, the screen says so and offers "Try again" — a person would tap it once.
  let attempts = 1;
  while ((await result.getAttribute("data-status")) === "unavailable" && attempts < 3) {
    attempts++;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(result).toBeHidden({ timeout: 10_000 }).catch(() => {}); // "Looking…" replaces the result while it works
    await expect(result).toBeVisible({ timeout: 240_000 });
  }
  return { status: (await result.getAttribute("data-status")) ?? "", attempts };
}

test("identify: a held-out photo of Pepper is offered as a possible match, and nothing is linked until confirmed", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, "Aisha");
  await openCat(page, "Pepper");
  const sawBefore = await page.getByRole("link", { name: /Aisha saw/ }).count();
  await page.goto("/scan");
  // camera or file first, with finding the cat by hand always beside it; photo matching is labelled for what it is
  await expect(page.getByTestId("scan-camera")).toHaveText("Take a photo");
  await expect(page.getByTestId("scan-library")).toHaveText("Choose a photo");
  await expect(page.getByTestId("scan-manual").getByRole("searchbox")).toBeVisible();
  await expect(page.getByTestId("identify-search")).toBeVisible();
  await expect(page.getByTestId("scan-honesty")).toContainText("Experimental");
  await expect(page.getByTestId("scan-notice")).toContainText("deleted unless you choose to save it");
  await expect(page.getByTestId("identify-examples")).toHaveCount(0); // prepared samples are for the guest demo only
  const { status, attempts } = await scan(page, photo("known/pepper/pepper_06.jpg")); // never used as a reference (assets/cats/roles.json)
  note("identify-attempts", String(attempts));
  note("identify-status", status);
  expect(status).toBe("candidates");
  const result = page.getByTestId("identify-result");
  await expect(result).toHaveAttribute("data-scope", "neighbourhood");
  // one suggestion is in front as a question; up to three are offered, each a different cat
  await expect(result.getByRole("heading", { level: 2 }).first()).toHaveText("Is this Pepper?");
  const chips = page.getByTestId("candidate-chip");
  const n = Math.max(1, await chips.count()); // with a single suggestion there is nothing to switch between
  expect(n).toBeLessThanOrEqual(3);
  const names = n > 1 ? (await chips.allInnerTexts()).map((t) => t.trim()) : ["Pepper"];
  note("identify-candidates", names.join(", "));
  expect(names[0]).toBe("Pepper");
  expect(new Set(names).size).toBe(names.length);
  await expect(page.getByTestId("identify-candidate")).toHaveCount(1);
  await expect(page.getByTestId("identify-candidate")).toContainText("Check:"); // markings to compare, not a score
  await expect(page.getByText("Closer match")).toHaveCount(0); // the stronger label was wrong too often in testing, so it is gone
  await expect(result).not.toContainText(/\d+\s?%|confidence|score/i);
  await expect(page.getByText("A suggestion from photo similarity, not an identification.", { exact: false })).toBeVisible();
  // the person's own photo stays beside the reference, and either can be opened large to compare markings
  const compare = page.getByTestId("scan-compare");
  await expect(compare.getByTestId("compare-query")).toHaveAccessibleName("Your photo. Enlarge");
  await expect(compare.getByTestId("compare-reference")).toHaveAccessibleName("Reference photo of Pepper. Enlarge");
  await compare.getByTestId("compare-reference").click();
  const large = page.getByTestId("enlarged");
  await expect(large).toBeVisible();
  await expect(large.getByRole("img", { name: "Reference photo of Pepper" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(large).toHaveCount(0);
  await expect(compare.getByTestId("compare-reference")).toBeFocused(); // focus goes back to what opened it
  await compare.getByTestId("compare-query").click();
  await expect(page.getByTestId("enlarged").getByRole("img", { name: "Your photo" })).toBeVisible();
  await page.getByTestId("enlarged").getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("enlarged")).toHaveCount(0);
  await page.screenshot({ path: "docs/evidence/release/final/identify-candidates-390.png", fullPage: true });
  await expect(page.getByTestId("identify-none")).toBeVisible(); // "none of these" is always offered
  await expect(page.getByTestId("identify-search")).toBeVisible(); // and so is finding the cat by hand

  await page.getByRole("button", { name: "Yes, this is Pepper" }).click();
  // step 2: saving the image is a separate, explicit choice
  await expect(page.getByTestId("identify-confirm")).toBeVisible();
  await expect(page.getByTestId("chosen-name")).toHaveText("Pepper");
  await expect(page.getByTestId("identify-finish")).toBeDisabled();
  await page.getByRole("button", { name: "Save to gallery" }).click();
  await expect(page.getByTestId("identify-finish")).toBeDisabled(); // not until the photo has been checked for people and places
  await page.getByRole("button", { name: "Don't save" }).click();
  await page.getByTestId("identify-finish").click();
  // step 3, separate again: saying which cat it is has logged nothing. "Did you see it?" is its own question.
  const sighting = page.getByTestId("scan-sighting");
  await expect(sighting).toBeVisible();
  await expect(sighting.getByTestId("scan-note")).toHaveText("Your photo was deleted.");
  await expect(sighting.getByRole("heading", { name: "Save a sighting of Pepper?" })).toBeVisible();
  await expect(sighting).toContainText("Only if you saw Pepper yourself just now");
  await expect(page.getByTestId("confirm-sighting")).toBeVisible();
  await page.getByTestId("skip-sighting").click(); // "Not now"
  await expect(page.getByTestId("identify-done")).toBeVisible();
  await expect(page.getByTestId("identify-done")).toContainText("You chose Pepper");
  // nothing was linked or logged: no new sighting by Aisha on Pepper's record, and no card
  await page.getByTestId("identify-done").getByRole("link", { name: "Open Pepper's profile" }).click();
  await expect(page).toHaveURL(/\/cats\/[0-9a-f-]{36}$/);
  await expect(page.locator("h1")).toContainText("Pepper");
  await expect(page.getByRole("link", { name: /Aisha saw/ })).toHaveCount(sawBefore);
});

test("identify: a held-out photo of Mochi is not close enough: no clear match, Mochi listed first as similar-looking, and the person can still pick her", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, "Aisha");
  await openCat(page, "Mochi");
  const sawBefore = await page.getByRole("link", { name: /Aisha saw/ }).count();
  const { status } = await scan(page, photo("known/mochi/mochi_08.jpg")); // never used as a reference
  note("identify-below-floor-status", status);
  expect(status, "an outage must not pass as a rejection").not.toBe("unavailable");
  expect(status).toBe("no_match");
  await expect(page.getByRole("heading", { name: "No clear match" })).toBeVisible();
  await expect(page.getByTestId("identify-candidate")).toHaveCount(0); // nothing is called a match
  await expect(page.getByTestId("scan-candidates")).toHaveCount(0);
  // the nearest cats are there for comparing by eye, every one labelled as not a match
  const similar = page.getByTestId("identify-similar");
  await expect(similar).toHaveAccessibleName("Similar-looking cats, not matches");
  const listed = similar.getByTestId("candidate-chip");
  expect(await listed.count()).toBeLessThanOrEqual(3);
  note("identify-similar", (await listed.allInnerTexts()).map((t) => t.trim()).join(", "));
  await expect(listed.first()).toContainText("Mochi");
  await expect(listed.first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("identify-similar-cat")).toContainText("Similar-looking, not a match");
  await expect(page.getByText("These are only the nearest in appearance", { exact: false })).toBeVisible();
  await expect(page.getByTestId("compare-reference")).toHaveAccessibleName("Reference photo of Mochi. Enlarge");
  await expect(page.getByTestId("identify-none")).toHaveText("None of these");
  await page.screenshot({ path: "docs/evidence/release/final/identify-similar-390.png", fullPage: true });
  // looking at another of the listed cats changes the reference beside the photo, and nothing else
  if ((await listed.count()) > 1) {
    const other = (await listed.nth(1).innerText()).trim();
    await listed.nth(1).click();
    await expect(page.getByTestId("compare-reference")).toHaveAccessibleName(`Reference photo of ${other}. Enlarge`);
    await expect(page.getByTestId("identify-yes")).toHaveText(`It is ${other}`);
    await listed.first().click();
  }
  // the person recognises her by the markings and says so; saving the photo is still a separate choice
  await expect(page.getByTestId("identify-yes")).toHaveText("It is Mochi");
  await page.getByTestId("identify-yes").click();
  await expect(page.getByTestId("identify-confirm")).toBeVisible();
  await page.getByRole("button", { name: "Don't save" }).click();
  await page.getByTestId("identify-finish").click();
  // and so is the sighting. This time she did see Mochi: it goes on the shared record once, and her first sighting
  // of a cat is what starts a card (a later one would simply be saved).
  await expect(page.getByTestId("scan-sighting").getByTestId("chosen-name")).toHaveText("Mochi");
  await page.getByTestId("confirm-sighting").click();
  await expect(page.getByTestId("reveal").or(page.getByTestId("identify-done"))).toBeVisible();
  const first = (await page.getByTestId("reveal").count()) > 0;
  note("scan-sighting-outcome", first ? "first sighting: card revealed" : "sighting saved, card unchanged");
  if (first) {
    await expect(page).toHaveURL(/\/collection\/[0-9a-f-]{36}\?from=stamp/);
    await expect(page.getByTestId("reveal-line")).toHaveText("You met Mochi. Only you see this card.");
  } else {
    await expect(page.getByTestId("identify-done")).toContainText("Sighting of Mochi saved.");
  }
  const id = await openCat(page, "Mochi");
  await expect(page.getByRole("link", { name: /Aisha saw/ })).toHaveCount(sawBefore + 1); // once
  await page.goto(`/collection/${id}`);
  await expect(page.getByTestId("fieldbook-card").first()).toHaveAttribute("data-base", "met");
});

test("identify: a cat that is not enrolled gets no suggestion, and the manual list still works", async ({ page }) => {
  test.setTimeout(300_000);
  // This stock photo shows a brown tabby that is NOT in the neighbourhood: the demo's Kopi is a different animal
  // (the team's own photograph). A wrong suggestion here would be a false match.
  await signIn(page, "Aisha");
  const { status } = await scan(page, photo("known/kopi/kopi_04.jpg"));
  note("unenrolled-status", status);
  expect(status, "an outage must not pass as a rejection").not.toBe("unavailable");
  expect(status).toBe("no_match");
  await expect(page.getByTestId("identify-candidate")).toHaveCount(0);
  // the nearest cats are listed for comparing by eye, labelled as not a match (for a new cat they are all different cats)
  await expect(page.getByTestId("identify-similar")).toHaveAccessibleName("Similar-looking cats, not matches");
  await expect(page.getByTestId("identify-similar-cat")).toContainText("Similar-looking, not a match");
  await expect(page.getByTestId("identify-result")).toContainText("if this cat is new here, all of them are different cats");
  await expect(page.getByTestId("identify-none")).toHaveText("None of these");
  await page.screenshot({ path: "docs/evidence/release/final/identify-no-match-390.png", fullPage: true });
  // the person can carry on by hand from the same screen: the search finds a cat by its markings
  await page.getByTestId("identify-search").fill("long-haired");
  await expect(page.getByTestId("manual-results").getByRole("button")).toHaveCount(1);
  await expect(page.getByTestId("manual-Oreo")).toBeVisible();
  await page.getByTestId("identify-search").fill("");
  // "None of these" links nothing, deletes the private copy, and offers to add the cat
  await page.getByTestId("identify-none").click();
  const done = page.getByTestId("identify-done");
  await expect(done.getByRole("heading")).toHaveText("No cat linked");
  await expect(done).toContainText("Your photo was deleted.");
  await expect(done.getByRole("link", { name: "Add this cat to the directory" })).toHaveAttribute("href", "/cats/new");
  // nothing was created (still six cats)
  await page.goto("/cats");
  await expect(page.getByTestId("cat-grid").getByRole("link")).toHaveCount(6);
});

test("identify: a photo with no cat gives no candidates", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, "Aisha");
  const { status, attempts } = await scan(page, photo("negative/neg_01.jpg"));
  note("identify-attempts", String(attempts));
  expect(status).toBe("no_cat");
  await expect(page.getByTestId("identify-candidate")).toHaveCount(0);
  await expect(page.getByTestId("identify-similar")).toHaveCount(0);
  await expect(page.getByTestId("identify-yes")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "We couldn't find a cat in this photo" })).toBeVisible();
  // the person is not stuck: another photo, "there is a cat" (their call), or the list
  await expect(page.getByRole("button", { name: "Try another photo" })).toBeVisible();
  await expect(page.getByTestId("identify-force")).toHaveText("There is a cat. Compare anyway");
  await expect(page.getByTestId("identify-search")).toBeVisible();
});

test("scan without a camera or a usable photo: finding the cat by hand reaches the same sighting step", async ({ page }) => {
  await signIn(page, "Chitra");
  await page.goto("/scan");
  await expect(page.getByTestId("scan-notice")).toContainText("If your camera doesn't open, use Choose a photo, or find the cat yourself below.");
  await page.getByTestId("identify-search").fill("pep");
  await page.getByTestId("manual-Pepper").click();
  // no photo was involved, so there is nothing to keep or delete: straight to the separate sighting question
  await expect(page.getByTestId("identify-confirm")).toHaveCount(0);
  const sighting = page.getByTestId("scan-sighting");
  await expect(sighting.getByTestId("chosen-name")).toHaveText("Pepper");
  await expect(sighting.getByTestId("chosen-name")).toBeFocused();
  await expect(page.getByTestId("confirm-sighting")).toBeVisible();
  await page.getByTestId("skip-sighting").click();
  await expect(page.getByTestId("identify-done")).toContainText("You chose Pepper");
  await expect(page.getByTestId("identify-done")).toContainText("Nothing was saved.");
  await page.getByRole("button", { name: "Scan another photo" }).click();
  await expect(page.getByTestId("scan-pick")).toBeVisible();
  // a search that finds nothing says so and points at the full directory
  await page.getByTestId("identify-search").fill("zzzz");
  await expect(page.getByTestId("manual-results")).toContainText("No cat here matches that.");
  await expect(page.getByTestId("manual-results").getByRole("link", { name: "Open the full directory" })).toHaveAttribute("href", "/cats");
});

test("guest identify: a prepared example runs the real matching, shows what it returns, and keeps nothing", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/sign-in");
  await page.getByTestId("play-as-guest").click();
  await page.waitForURL((u) => u.pathname === "/");
  await mainNav(page).getByRole("link", { name: "Scan" }).click(); // one tap from a primary tab
  const examples = page.getByTestId("identify-examples");
  await expect(examples).toBeVisible();
  await expect(examples.getByRole("button")).toHaveCount(5);
  // each sample says what it is before it is chosen
  await expect(page.getByTestId("example-a")).toContainText("In the demo gallery");
  await expect(page.getByTestId("example-c")).toContainText("Not in the demo gallery");
  await expect(page.getByTestId("example-d")).toContainText("Lookalike");
  await expect(page.getByTestId("example-e")).toContainText("No cat");
  // a guest may also scan a photo of their own, and is told first where it goes (covered in 10-guest-game)
  await expect(page.getByTestId("scan-notice")).toContainText("Demo cats only. Your photo is compared with the fictional demo gallery on Ranew's server and is not kept.");
  const [reply] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/identify/example/") && r.request().method() === "POST", { timeout: 240_000 }),
    page.getByTestId("example-a").click(),
  ]);
  const body = await reply.json();
  note("guest-identify-example-a", JSON.stringify({ status: body.status, candidates: (body.candidates ?? []).map((c: { name: string; band: string }) => `${c.name} (${c.band})`), ms: body.ms, reason: body.reason }));
  // the answer is whatever the model path returned; a fallback or an outage must not look like a match
  expect(body.status, `reason: ${body.reason}`).not.toBe("unavailable");
  expect(body.photoId).toBeNull(); // nothing was stored
  expect(body.scope).toBe("demo");
  expect(body.sample).toEqual({ key: "a", kind: "known", kindLabel: "In the demo gallery" });
  expect(JSON.stringify(body)).not.toMatch(/similarity|embedding|vector|object_key|objectKey/i);
  const result = page.getByTestId("identify-result");
  await expect(result).toHaveAttribute("data-status", body.status);
  await expect(result).toHaveAttribute("data-scope", "demo");
  await expect(result.getByTestId("fiction-tag")).toHaveText("Sample A · In the demo gallery");
  await expect(page.getByTestId("scan-scope")).toHaveText("Demo cats only · photo not kept");
  await expect(result.getByRole("heading", { level: 2 }).first()).toBeVisible();
  if (body.status === "candidates") await expect(result.getByRole("heading", { level: 2 }).first()).toHaveText(`Is this ${body.candidates[0].name}?`);
  if (body.status === "no_match") await expect(result.getByRole("heading", { level: 2 }).first()).toHaveText("No clear match");
  if (body.status === "no_match" && body.similar?.length) await expect(page.getByTestId("identify-similar-cat")).toContainText("Similar-looking, not a match");
  note("guest-identify-example-a-similar", (body.similar ?? []).map((c: { name: string }) => c.name).join(", "));
  // an example of a cat that is not in the neighbourhood: recorded, and never more than three suggestions
  await page.getByRole("button", { name: "Discard and start over" }).click();
  const [reply2] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/identify/example/c") && r.request().method() === "POST", { timeout: 120_000 }),
    page.getByTestId("example-c").click(),
  ]);
  const unknown = await reply2.json();
  note("guest-identify-example-c", JSON.stringify({ status: unknown.status, candidates: (unknown.candidates ?? []).map((c: { name: string; band: string }) => `${c.name} (${c.band})`), ms: unknown.ms }));
  expect((unknown.candidates ?? []).length).toBeLessThanOrEqual(3);
  expect(unknown.photoId).toBeNull();
  await expect(page.getByTestId("identify-result")).toHaveAttribute("data-status", unknown.status);
  // an example key that does not exist is refused
  expect((await page.request.post("/api/identify/example/zz", { headers: { origin: new URL(page.url()).origin } })).status()).toBe(404);
  // looking at samples earned nothing
  await page.goto("/collection");
  await expect(page.getByTestId("fieldbook-empty")).toBeVisible();
});

test("identify: a file that is not a photo is refused with a useful message", async ({ page }) => {
  await signIn(page, "Aisha");
  await page.goto("/scan");
  await page.getByTestId("identify-file").setInputFiles({ name: "notes.jpg", mimeType: "image/jpeg", buffer: Buffer.from("this is not an image") });
  await page.getByTestId("identify-submit").click();
  await expect(page.getByText(/isn't a photo we can read|JPEG, PNG or WebP/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("identify-result")).toHaveCount(0); // no result is invented
  // a file that does not even claim to be an image never leaves the device
  await page.getByRole("button", { name: "Different photo" }).click();
  let sent = 0;
  page.on("request", (r) => { if (new URL(r.url()).pathname === "/api/identify") sent++; });
  await page.getByTestId("identify-file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("plain text") });
  await expect(page.getByText("That file isn't a photo. Choose a JPEG, PNG or WebP image.")).toBeVisible();
  await expect(page.getByTestId("identify-submit")).toHaveCount(0);
  expect(sent).toBe(0);
});

test("character bio: assembled from approved facts (or drafted by the model when writing help is on), edited and approved by a person", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, "Aisha");
  const id = await openCat(page, "Pepper");
  await page.goto(`/cats/${id}/bio`);
  await expect(page.getByTestId("bio-facts").getByRole("listitem").first()).toBeVisible();
  await page.getByTestId("bio-draft").click();
  const source = page.getByTestId("bio-source");
  await expect(source).toBeVisible({ timeout: 200_000 });
  note("bio-source", `${await source.getAttribute("data-source")}: ${await source.innerText()}`);
  if (!WRITING) expect(await source.getAttribute("data-source"), "default profile: no language model involved").not.toBe("ai");
  const text = await page.locator("#bio-text").inputValue();
  note("bio-draft", text);
  expect(text).toContain("Pepper");
  expect(text.length).toBeGreaterThan(20);
  // an edit that invents contact details is blocked before approval
  await page.locator("#bio-text").fill(`${text} Call 9123 4567.`);
  await expect(page.getByTestId("bio-approve")).toBeDisabled();
  await page.locator("#bio-text").fill(text);
  await page.getByTestId("bio-approve").click();
  await expect(page).toHaveURL(new RegExp(`/cats/${id}`));
  await expect(page.getByText(text.slice(0, 40))).toBeVisible();
});
