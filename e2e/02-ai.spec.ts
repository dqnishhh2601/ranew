// Gate 2 in a real browser, against the REAL local models (no stubs): speech-to-text, image detection and
// embedding, and the small language model. Where a feature may legitimately fall back (model too slow or its
// output rejected), the test records which path ran instead of pretending the AI path succeeded.
import { expect, test, waitForApp, openCat, photo, session, signIn } from "./helpers";

const note = (type: string, description: string) => test.info().annotations.push({ type, description });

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

test("identify: a held-out photo of Kopi returns candidates, and nothing is linked until confirmed", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, "Aisha");
  await page.goto("/identify");
  await page.getByTestId("identify-file").setInputFiles(photo("known/kopi/kopi_04.jpg")); // never used as a reference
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
  note("identify-attempts", String(attempts));
  const status = await result.getAttribute("data-status");
  note("identify-status", status ?? "");
  expect(status).toBe("candidates");
  const candidates = page.getByTestId("identify-candidate");
  const n = await candidates.count();
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThanOrEqual(3);
  note("identify-candidates", (await candidates.allInnerTexts()).map((t) => t.split("\n")[0]).join(", "));
  await expect(candidates.first()).toContainText("Kopi");
  await expect(page.getByText("Suggestions from photo similarity — not an identification.", { exact: false })).toBeVisible();
  await expect(page.getByTestId("identify-none")).toBeVisible(); // "none of these" is always offered

  await page.getByRole("button", { name: "Yes, this is Kopi" }).click();
  await expect(page.getByTestId("identify-confirm")).toBeVisible();
  await expect(page.getByTestId("identify-finish")).toBeDisabled(); // saving the image is a separate, explicit choice
  await page.getByRole("button", { name: "Don't save" }).click();
  await page.getByTestId("identify-finish").click();
  await expect(page.getByTestId("identify-done")).toBeVisible();
  await expect(page.getByTestId("identify-done")).toContainText("Kopi");
});

test("identify: a photo with no cat gives no candidates", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, "Aisha");
  await page.goto("/identify");
  await page.getByTestId("identify-file").setInputFiles(photo("negative/neg_01.jpg"));
  await page.getByTestId("identify-submit").click();
  const result = page.getByTestId("identify-result");
  await expect(result).toBeVisible({ timeout: 240_000 });
  let attempts = 1;
  while ((await result.getAttribute("data-status")) === "unavailable" && attempts < 3) { // busy server: tap "Try again", as a person would
    attempts++;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(result).toBeHidden({ timeout: 10_000 }).catch(() => {});
    await expect(result).toBeVisible({ timeout: 240_000 });
  }
  note("identify-attempts", String(attempts));
  expect(await result.getAttribute("data-status")).toBe("no_cat");
  await expect(page.getByTestId("identify-candidate")).toHaveCount(0);
});

test("identify: a file that is not a photo is refused with a useful message", async ({ page }) => {
  await signIn(page, "Aisha");
  await page.goto("/identify");
  await page.getByTestId("identify-file").setInputFiles({ name: "notes.jpg", mimeType: "image/jpeg", buffer: Buffer.from("this is not an image") });
  await page.getByTestId("identify-submit").click();
  await expect(page.getByText(/isn't a photo we can read|JPEG, PNG or WebP/)).toBeVisible({ timeout: 30_000 });
});

test("daily summary: engine facts first, then the model's order or a labelled fallback", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, "Aisha");
  const card = page.getByTestId("daily-summary");
  await expect(card).toBeVisible();
  await expect(page.getByTestId("summary-source")).not.toContainText("Asking the local language model", { timeout: 150_000 });
  note("summary-source", `${await card.getAttribute("data-source")}: ${await page.getByTestId("summary-source").innerText()}`);
  // whichever path ran, every line is a real cat with an engine reason
  const lines = await card.getByRole("listitem").allInnerTexts();
  expect(lines.length).toBeGreaterThan(0);
  for (const l of lines.map((x) => x.replace(/\s+/g, " "))) expect(l).toMatch(/(Mochi|Oreo|Kopi|Ginger|Pepper|Kaya).*(follow-up|Not seen|No feeding)/);
});

test("character bio: drafted from approved facts, previewed, edited and approved by a person", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, "Aisha");
  const id = await openCat(page, "Pepper");
  await page.goto(`/cats/${id}/bio`);
  await expect(page.getByTestId("bio-facts").getByRole("listitem").first()).toBeVisible();
  await page.getByTestId("bio-draft").click();
  const source = page.getByTestId("bio-source");
  await expect(source).toBeVisible({ timeout: 200_000 });
  note("bio-source", `${await source.getAttribute("data-source")}: ${await source.innerText()}`);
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
