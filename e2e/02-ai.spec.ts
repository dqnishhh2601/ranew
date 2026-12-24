// Gate 2 in a real browser, against the REAL local models (no stubs): speech-to-text, image detection and
// embedding, and the small language model. Where a feature may legitimately fall back (model too slow or its
// output rejected), the test records which path ran instead of pretending the AI path succeeded.
import { mkdirSync } from "node:fs";
import { expect, test, waitForApp, openCat, photo, session, signIn } from "./helpers";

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

test("identify: a held-out photo of Pepper is offered as a possible match, and nothing is linked until confirmed", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, "Aisha");
  await page.goto("/identify");
  // finding a cat by name comes first on the page; photo matching is labelled for what it is
  await expect(page.getByTestId("identify-search").getByRole("searchbox")).toBeVisible();
  await expect(page.getByTestId("identify-experimental")).toHaveText("Experimental");
  await page.getByTestId("identify-file").setInputFiles(photo("known/pepper/pepper_06.jpg")); // never used as a reference (assets/cats/roles.json)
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
  await expect(candidates.first()).toContainText("Pepper");
  await expect(candidates.first()).toContainText("Possible match");
  await expect(page.getByText("Closer match")).toHaveCount(0); // the stronger label was wrong too often in testing, so it is gone
  await page.screenshot({ path: "docs/evidence/release/final/identify-candidates-390.png", fullPage: true });
  await expect(page.getByText("Suggestions from photo similarity — not an identification.", { exact: false })).toBeVisible();
  await expect(page.getByTestId("identify-none")).toBeVisible(); // "none of these" is always offered

  await page.getByRole("button", { name: "Yes, this is Pepper" }).click();
  await expect(page.getByTestId("identify-confirm")).toBeVisible();
  await expect(page.getByTestId("identify-finish")).toBeDisabled(); // saving the image is a separate, explicit choice
  await page.getByRole("button", { name: "Don't save" }).click();
  await page.getByTestId("identify-finish").click();
  await expect(page.getByTestId("identify-done")).toBeVisible();
  await expect(page.getByTestId("identify-done")).toContainText("Pepper");
});

test("identify: a held-out photo of Mochi is not close enough: no clear match, Mochi listed first as similar-looking, and the person can still pick her", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, "Aisha");
  await page.goto("/identify");
  await page.getByTestId("identify-file").setInputFiles(photo("known/mochi/mochi_08.jpg")); // never used as a reference
  await page.getByTestId("identify-submit").click();
  const result = page.getByTestId("identify-result");
  await expect(result).toBeVisible({ timeout: 240_000 });
  const status = await result.getAttribute("data-status");
  note("identify-below-floor-status", status ?? "");
  expect(status, "an outage must not pass as a rejection").not.toBe("unavailable");
  expect(status).toBe("no_match");
  await expect(page.getByRole("heading", { name: "No clear match" })).toBeVisible();
  await expect(page.getByTestId("identify-candidate")).toHaveCount(0); // nothing is called a match
  const similar = page.getByTestId("identify-similar");
  await expect(similar.getByRole("heading")).toHaveText("Similar-looking cats, not a match");
  const listed = similar.getByTestId("identify-similar-cat");
  expect(await listed.count()).toBeLessThanOrEqual(3);
  note("identify-similar", (await listed.allInnerTexts()).map((t) => t.split("\n")[0]).join(", "));
  await expect(listed.first()).toContainText("Mochi");
  await expect(page.getByTestId("identify-none")).toHaveText("None of these");
  await page.screenshot({ path: "docs/evidence/release/final/identify-similar-390.png", fullPage: true });
  // the person recognises her by the markings and says so; saving the photo is still a separate choice
  await similar.getByRole("button", { name: "It's Mochi" }).click();
  await expect(page.getByTestId("identify-confirm")).toBeVisible();
  await page.getByRole("button", { name: "Don't save" }).click();
  await page.getByTestId("identify-finish").click();
  await expect(page.getByTestId("identify-done")).toContainText("Mochi");
});

test("identify: a cat that is not enrolled gets no suggestion, and the manual list still works", async ({ page }) => {
  test.setTimeout(300_000);
  // This stock photo shows a brown tabby that is NOT in the neighbourhood: the demo's Kopi is a different animal
  // (the team's own photograph). A wrong suggestion here would be a false match.
  await signIn(page, "Aisha");
  await page.goto("/identify");
  await page.getByTestId("identify-file").setInputFiles(photo("known/kopi/kopi_04.jpg"));
  await page.getByTestId("identify-submit").click();
  const result = page.getByTestId("identify-result");
  await expect(result).toBeVisible({ timeout: 240_000 });
  const status = await result.getAttribute("data-status");
  note("unenrolled-status", status ?? "");
  expect(status, "an outage must not pass as a rejection").not.toBe("unavailable");
  expect(status).toBe("no_match");
  await expect(page.getByTestId("identify-candidate")).toHaveCount(0);
  // the nearest cats are listed for comparing by eye, labelled as not a match (for a new cat they are all different cats)
  await expect(page.getByTestId("identify-similar").getByRole("heading")).toHaveText("Similar-looking cats, not a match");
  // nothing was created (still six cats), and the person can carry on by hand
  await expect(page.getByTestId("identify-none")).toHaveText("None of these");
  await page.screenshot({ path: "docs/evidence/release/final/identify-no-match-390.png", fullPage: true });
  await page.goto("/cats");
  await expect(page.getByTestId("cat-grid").getByRole("link")).toHaveCount(6);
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

test("guest identify: a prepared example runs the real matching, shows what it returns, and offers no upload", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /Continue as guest/ }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await page.getByRole("link", { name: "Identify" }).click(); // one tap from a primary tab
  await expect(page.getByTestId("identify-examples")).toBeVisible();
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  const [reply] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/identify/example/") && r.request().method() === "POST", { timeout: 240_000 }),
    page.getByTestId("example-a").click(),
  ]);
  const body = await reply.json();
  note("guest-identify-example-a", JSON.stringify({ status: body.status, candidates: (body.candidates ?? []).map((c: { name: string; band: string }) => `${c.name} (${c.band})`), ms: body.ms, reason: body.reason }));
  // the answer is whatever the model path returned; a fallback or an outage must not look like a match
  expect(body.status, `reason: ${body.reason}`).not.toBe("unavailable");
  expect(body.photoId).toBeNull(); // nothing was stored
  await expect(page.getByTestId("example-result").getByRole("heading", { level: 2 })).toBeVisible();
  if (body.status === "candidates") await expect(page.getByTestId("example-result")).toContainText(body.candidates[0].name);
  if (body.status === "no_match" && body.similar?.length) await expect(page.getByTestId("example-similar")).toContainText("Similar-looking cats, not a match");
  note("guest-identify-example-a-similar", (body.similar ?? []).map((c: { name: string }) => c.name).join(", "));
  // an example of a cat that is not in the neighbourhood: recorded, and never more than three suggestions
  const [reply2] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/identify/example/c") && r.request().method() === "POST", { timeout: 120_000 }),
    page.getByTestId("example-c").click(),
  ]);
  const unknown = await reply2.json();
  note("guest-identify-example-c", JSON.stringify({ status: unknown.status, candidates: (unknown.candidates ?? []).map((c: { name: string; band: string }) => `${c.name} (${c.band})`), ms: unknown.ms }));
  expect((unknown.candidates ?? []).length).toBeLessThanOrEqual(3);
  // an example key that does not exist is refused, as is a guest upload
  expect((await page.request.post("/api/identify/example/zz", { headers: { origin: new URL(page.url()).origin } })).status()).toBe(404);
});

test("identify: a file that is not a photo is refused with a useful message", async ({ page }) => {
  await signIn(page, "Aisha");
  await page.goto("/identify");
  await page.getByTestId("identify-file").setInputFiles({ name: "notes.jpg", mimeType: "image/jpeg", buffer: Buffer.from("this is not an image") });
  await page.getByTestId("identify-submit").click();
  await expect(page.getByText(/isn't a photo we can read|JPEG, PNG or WebP/)).toBeVisible({ timeout: 30_000 });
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
