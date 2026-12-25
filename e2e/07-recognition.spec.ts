// Recognition release test, part 1 of 3 ("does a new upload really run inference?"), in a real browser against
// the production build, signed in as an ordinary caretaker. It runs last because it changes the reference set.
//
// What it proves, and how:
//   • the photo goes through the real endpoint, encoder and database comparison: the response carries the encoder
//     version, the vector size, how many approved references were in scope and the measured times;
//   • the answer follows the reference set, not the file: the same photograph gets "no match" before its cat is
//     enrolled, a suggestion after one reference is approved, and "no match" again once that reference is removed;
//   • file names and bytes play no part: every upload is re-encoded here (new bytes, no metadata) under a random name.
// The trace it writes holds no vector, similarity, storage key, file name or personal detail. The cats are fictional.
// Parts 2 and 3 (same individual in another photo, and knowing when nobody matches) are measured on a separate
// labelled set by eval/reid, not here: one browser example is a demonstration, never an accuracy figure.
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import sharp from "sharp";
import type { Page } from "@playwright/test";
import { expect, photo, session, test, writeEvidence } from "./helpers";

interface Trace { model: string; dims: number; scope: string; referencesInScope: number; referencesPerCat: number; referencesCompared: number; catsCompared: number; inferenceMs: number; compareMs: number }
interface Cat { catId: string; name: string }
interface Reply { status: string; candidates: Cat[]; similar: Cat[]; trace?: Trace }
/** Where a cat stands in the reply: 1 = first, 0 = not mentioned at all, in either list. */
const place = (r: Reply, name: string) => [...r.candidates, ...r.similar].findIndex((c) => c.name === name) + 1;
const steps: Record<string, unknown>[] = [];

/** A fresh copy of a held-out photograph: new pixels-to-bytes encoding, no metadata, random file name. */
async function fresh(rel: string) {
  const buffer = await sharp(photo(rel)).rotate().resize({ width: 1100, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  const meta = await sharp(buffer).metadata();
  expect(meta.exif, "the upload carries no EXIF").toBeUndefined();
  return { name: `${randomUUID()}.jpg`, mimeType: "image/jpeg", buffer };
}

async function ask(page: Page, rel: string, step: string): Promise<Reply> {
  await page.goto("/scan");
  await page.getByTestId("identify-file").setInputFiles(await fresh(rel));
  await expect(page.getByRole("img", { name: "Your photo" })).toBeVisible(); // the person sees their photo before it is sent
  for (let attempt = 1; attempt <= 3; attempt++) {
    const answered = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/identify" && r.request().method() === "POST", { timeout: 240_000 });
    if (attempt === 1) await page.getByTestId("identify-submit").click();
    else await page.getByRole("button", { name: "Try again" }).click();
    const response = await answered;
    expect(response.status()).toBe(200);
    const reply = (await response.json()) as Reply;
    if (reply.status === "unavailable") continue; // models still loading: the screen offers "Try again", as a person would
    await expect(page.getByTestId("identify-result")).toHaveAttribute("data-status", reply.status);
    await expect(page.getByTestId("identify-result")).toHaveAttribute("data-scope", "neighbourhood"); // a caretaker's scan is against their own neighbourhood
    steps.push({ step, attempt, status: reply.status, shownAsPossibleMatch: reply.candidates.map((c) => c.name), shownAsSimilarLookingNotAMatch: reply.similar.map((c) => c.name), trace: reply.trace });
    // what the person sees agrees with the reply
    if (reply.status === "candidates") {
      await expect(page.getByTestId("identify-result").getByRole("heading", { level: 2 }).first()).toHaveText(`Is this ${reply.candidates[0].name}?`);
      await expect(page.getByTestId("identify-candidate")).toHaveCount(1);
      await expect(page.getByTestId("compare-reference")).toHaveAccessibleName(`Reference photo of ${reply.candidates[0].name}. Enlarge`);
      // every suggested cat is offered, in the reply's order, and no more
      if (reply.candidates.length > 1) expect((await page.getByTestId("scan-candidates").getByTestId("candidate-chip").allInnerTexts()).map((t) => t.trim())).toEqual(reply.candidates.map((c) => c.name));
      else await expect(page.getByTestId("candidate-chip")).toHaveCount(0);
      await expect(page.getByTestId("identify-similar")).toHaveCount(0);
    }
    if (reply.status === "no_match") {
      await expect(page.getByRole("heading", { name: "No clear match" })).toBeVisible();
      await expect(page.getByTestId("identify-candidate")).toHaveCount(0); // nothing is called a match
    }
    if (reply.status === "no_match" && reply.similar.length) {
      await expect(page.getByTestId("identify-similar")).toHaveAccessibleName("Similar-looking cats, not matches");
      await expect(page.getByTestId("identify-similar-cat")).toContainText("Similar-looking, not a match");
      await expect(page.getByTestId("identify-similar-cat")).toContainText(reply.similar[0].name); // the nearest is the one in front
      if (reply.similar.length > 1) expect((await page.getByTestId("identify-similar").getByTestId("candidate-chip").allInnerTexts()).map((t) => t.trim())).toEqual(reply.similar.map((c) => c.name));
    }
    return reply;
  }
  throw new Error("the image models never became available");
}

test("recognition runs for real: the answer follows the approved reference set, not the file", async ({ browser }) => {
  test.setTimeout(900_000);
  const aisha = await session(browser, "Aisha");
  const page = aisha.page;

  // 1. Held-out photographs of enrolled cats (never references: assets/cats/roles.json). One is close enough to be
  //    offered as a possible match. The other is not: the app says "No clear match" and lists the nearest cats as
  //    similar-looking, with the right cat first. Both outcomes are what the thresholds tested in docs/evidence/reid produce.
  const known = await ask(page, "known/pepper/pepper_06.jpg", "held-out photo of an enrolled cat (Pepper)");
  expect(known.status).toBe("candidates");
  expect(known.candidates[0].name).toBe("Pepper");
  expect(known.similar).toEqual([]);
  expect(known.candidates.length).toBeLessThanOrEqual(3);
  expect(new Set(known.candidates.map((c) => c.catId)).size).toBe(known.candidates.length); // distinct cats
  const unsure = await ask(page, "known/mochi/mochi_08.jpg", "held-out photo of an enrolled cat (Mochi), below the floor");
  expect(unsure.status).toBe("no_match");
  expect(unsure.candidates).toEqual([]);
  expect(unsure.similar[0].name).toBe("Mochi");
  expect(unsure.similar.length).toBeLessThanOrEqual(3);
  const t = known.trace!;
  expect(t.model).toMatch(/dinov2/i);
  expect(t.dims).toBeGreaterThanOrEqual(64);
  expect(t.scope).toBe("own-neighbourhood");
  expect(t.referencesInScope).toBeGreaterThan(0);
  expect(t.referencesPerCat).toBe(3);
  expect(t.referencesCompared).toBeGreaterThan(0);
  expect(t.referencesCompared).toBeLessThanOrEqual(Math.min(t.referencesInScope, t.catsCompared * t.referencesPerCat));
  expect(t.inferenceMs).toBeGreaterThan(0);
  // the response never carries a vector or a similarity
  expect(JSON.stringify(known)).not.toMatch(/similarity|embedding|vector|object_key|objectKey/i);

  // 2. A cat nobody has enrolled: no match is offered, and "Teh" is of course nowhere in the reply
  const before = await ask(page, "known/kopi/kopi_04.jpg", "a cat that is not enrolled");
  expect(before.status).toBe("no_match");
  expect(before.candidates).toEqual([]);
  expect(place(before, "Teh")).toBe(0);

  // 3. Enrol that animal as a new fictional cat with one approved reference (a different photograph of it)
  await page.goto("/cats/new");
  await page.locator("#name").fill("Teh");
  await page.locator("#coat").fill("Brown tabby");
  await page.getByRole("button", { name: "Add cat" }).click();
  await expect(page).toHaveURL(/\/cats\/[0-9a-f-]{36}/);
  await page.goto("/photos/new");
  await page.locator("#photo-cat").selectOption({ label: "Teh" });
  await page.getByTestId("photo-file").setInputFiles(await fresh("known/kopi/kopi_01.jpg"));
  await page.getByTestId("photo-upload").click();
  await expect(page.getByTestId("photo-review")).toBeVisible({ timeout: 240_000 });
  await page.locator("#caption").fill("Teh by the planter");
  await page.getByTestId("photo-reviewed").check();
  await page.getByTestId("photo-share").click();
  await expect(page).toHaveURL(/\/photos/);
  const card = page.getByTestId("photo-card").filter({ hasText: "Teh by the planter" });
  await expect(card).toBeVisible();

  // 4. The same photograph as step 2 now puts Teh first, because the reference set changed. Whether that is shown as
  //    a possible match or only as the nearest similar-looking cat is the model's call; the trace records which.
  const after = await ask(page, "known/kopi/kopi_04.jpg", "the same photo after one reference of that cat was approved");
  expect(after.trace!.referencesInScope).toBe(before.trace!.referencesInScope + 1);
  expect(after.trace!.referencesCompared).toBe(before.trace!.referencesCompared + 1);
  expect(place(after, "Teh")).toBe(1);
  // nothing was linked or logged by asking: Teh still has no sighting
  await page.goto(`/cats/${[...after.candidates, ...after.similar][0].catId}`);
  await expect(page.getByText("No sighting recorded").first()).toBeVisible();

  // 5. Withdraw the reference: it stops matching at once
  await page.goto("/photos");
  await card.getByRole("button", { name: /Remove/ }).click();
  await card.getByRole("button", { name: "Remove photo" }).click();
  await expect(card).toHaveCount(0, { timeout: 15_000 });
  const withdrawn = await ask(page, "known/kopi/kopi_04.jpg", "the same photo after that reference was removed");
  expect(withdrawn.trace!.referencesInScope).toBe(before.trace!.referencesInScope);
  expect(withdrawn.status).toBe("no_match");
  expect(place(withdrawn, "Teh")).toBe(0);

  mkdirSync("docs/evidence/release", { recursive: true });
  writeEvidence("docs/evidence/release/recognition-browser-trace.json", JSON.stringify({
    what: "Requests sent by a signed-in caretaker's browser to POST /api/identify on the production build, with the reply's trace. Fictional cats. No vectors, similarities, storage keys or file names are in the reply.",
    browser: test.info().project.name,
    uploads: "each re-encoded in the test (new bytes, no metadata) and sent under a random file name",
    steps,
  }, null, 2) + "\n");
  await aisha.context.close();
});
