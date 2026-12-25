// Gate 3 in a real browser: photo feed, confidential reports, the moderator workflow, verification and merging,
// and the Community tab that now gathers requests, photos and recent care, each checked from the point of view of
// the people who must NOT see something as well as those who must.
import { GAME_ON, expect, guestSession, homeReady, mainNav, test, openCat, photo, selectCat, session, signIn } from "./helpers";

const note = (type: string, description: string) => test.info().annotations.push({ type, description });
const PLACE = "Ground floor, behind the east stairwell";
const OBSERVATION = "That horrible man obviously hates cats. At about 8pm I saw someone throw a stone at the grey cat near the benches.";
let reportUrl = "";

test("photos: share with a reviewed caption, like, and remove your own", async ({ browser }) => {
  test.setTimeout(300_000);
  const aisha = await session(browser, "Aisha");
  await aisha.page.goto("/photos/new");
  await aisha.page.locator("#photo-cat").selectOption({ label: "Ginger" });
  await aisha.page.getByTestId("photo-file").setInputFiles(photo("known/ginger/ginger_03.jpg"));
  await aisha.page.getByTestId("photo-upload").click();
  await expect(aisha.page.getByTestId("photo-review")).toBeVisible({ timeout: 240_000 });
  await expect(aisha.page.getByTestId("photo-share")).toBeDisabled(); // must confirm the photo was checked for people and places

  await aisha.page.locator("#caption").fill("Ginger lives at Blk 12 #03-45, call 9123 4567");
  await aisha.page.getByTestId("photo-reviewed").check();
  await expect(aisha.page.getByTestId("photo-share")).toBeDisabled(); // unsafe caption
  await aisha.page.locator("#caption").fill("Ginger enjoying the afternoon sun");
  await aisha.page.getByTestId("photo-share").click();
  await expect(aisha.page).toHaveURL(/\/photos/);
  const mine = aisha.page.getByTestId("photo-card").filter({ hasText: "Ginger enjoying the afternoon sun" });
  await expect(mine).toBeVisible();

  const ben = await session(browser, "Ben");
  await ben.page.goto("/photos");
  const theirs = ben.page.getByTestId("photo-card").filter({ hasText: "Ginger enjoying the afternoon sun" });
  await theirs.getByTestId("like-button").click();
  await expect(theirs.getByTestId("like-count")).toHaveText("1");
  await expect(theirs.getByRole("button", { name: /Remove/ })).toHaveCount(0); // not Ben's photo
  // Aisha's open feed updates by itself. (The five-second requirement is asserted in 01-core on an idle server;
  // here an image upload and a caption draft may still be using the CPU, so the limit is looser.)
  await expect(mine.getByTestId("like-count")).toHaveText("1", { timeout: 20_000 });

  await mine.getByRole("button", { name: "Remove" }).click();
  await mine.getByRole("button", { name: "Remove photo" }).click();
  await expect(aisha.page.getByTestId("photo-card").filter({ hasText: "Ginger enjoying the afternoon sun" })).toHaveCount(0);
  await expect(theirs).toHaveCount(0, { timeout: 20_000 });
  await aisha.context.close();
  await ben.context.close();
});

test("photos: caption ideas are suggestions, labelled by where they came from", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, "Chitra");
  await page.goto("/photos/new");
  await page.locator("#photo-cat").selectOption({ label: "Kaya" });
  await page.getByTestId("photo-file").setInputFiles(photo("known/kaya/kaya_05.jpg"));
  await page.getByTestId("photo-upload").click();
  await expect(page.getByTestId("photo-review")).toBeVisible({ timeout: 240_000 });
  await page.getByRole("button", { name: "Caption ideas" }).click();
  const options = page.getByTestId("caption-suggestions").getByRole("button");
  await expect(options.first()).toBeVisible({ timeout: 60_000 });
  note("caption-suggestions", (await page.getByTestId("caption-suggestions").innerText()).replace(/\n+/g, " | "));
  if (process.env.E2E_AI_WRITING !== "1") await expect(page.getByTestId("caption-suggestions")).not.toContainText("suggested by the model"); // default profile: standard wording only
  await expect(page.locator("#caption")).toHaveValue(""); // nothing is applied until chosen
  await options.first().click();
  await expect(page.locator("#caption")).toHaveValue(/Kaya/);
  await page.getByRole("button", { name: "Discard" }).click(); // the private draft is deleted, nothing shared
  await page.goto("/photos");
  await expect(page.getByTestId("photo-feed")).toBeVisible();
});

test("photos: gallery-only sharing shows on the cat's profile and stays out of the feed", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, "Chitra");
  await page.goto("/photos/new");
  await page.locator("#photo-cat").selectOption({ label: "Ginger" });
  await page.getByTestId("photo-file").setInputFiles(photo("known/ginger/ginger_07.jpg"));
  await page.getByTestId("photo-upload").click();
  await expect(page.getByTestId("photo-review")).toBeVisible({ timeout: 240_000 });
  await expect(page.getByTestId("photo-where-feed")).toBeChecked(); // the default is stated, and it is a choice
  await page.getByTestId("photo-where-gallery").check();
  await page.locator("#caption").fill("Ginger mid-stretch");
  await page.getByTestId("photo-reviewed").check();
  await page.getByTestId("photo-share").click();
  await expect(page).toHaveURL(/\/cats\/[0-9a-f-]{36}\?photo=1/);
  await expect(page.getByText("Photo added")).toBeVisible();
  await expect(page.getByRole("img", { name: "Ginger mid-stretch" })).toBeVisible();
  await page.goto("/photos");
  await expect(page.getByTestId("photo-feed")).toBeVisible();
  await expect(page.getByText("Ginger mid-stretch")).toHaveCount(0);
});

test("photos: one flag hides a photo for everyone until a moderator decides", async ({ browser }) => {
  const ben = await session(browser, "Ben");
  await ben.page.goto("/photos");
  const target = ben.page.getByTestId("photo-card").filter({ hasText: "Kopi mid-patrol" });
  await target.getByRole("button", { name: /Flag for review/ }).click();
  await target.getByRole("combobox").selectOption("face_or_person");
  await target.getByRole("button", { name: "Hide and send to moderators" }).click();
  await expect(ben.page.getByTestId("photo-card").filter({ hasText: "Kopi mid-patrol" })).toHaveCount(0);

  const aisha = await session(browser, "Aisha");
  await aisha.page.goto("/photos");
  await expect(aisha.page.getByTestId("photo-card").filter({ hasText: "Kopi mid-patrol" })).toHaveCount(0);
  await aisha.page.goto("/moderation"); // not a moderator
  await expect(aisha.page).toHaveURL(/\/me\?denied=moderation/);

  const devi = await session(browser, "Devi");
  await devi.page.goto("/moderation");
  const held = devi.page.getByTestId("held-photos").getByRole("listitem").filter({ hasText: "Kopi mid-patrol" });
  await expect(held).toContainText("person or face");
  await held.getByLabel("Reason").fill("No person in the frame");
  await held.getByTestId("held-restore").click();
  await expect(devi.page.getByText("No photos are waiting for review.")).toBeVisible();
  await aisha.page.goto("/photos");
  await expect(aisha.page.getByTestId("photo-card").filter({ hasText: "Kopi mid-patrol" })).toHaveCount(1);
  for (const s of [ben, aisha, devi]) await s.context.close();
});

test("report: wording help keeps the original, the reporter chooses, and gets a private receipt", async ({ browser }) => {
  test.setTimeout(240_000);
  const chitra = await session(browser, "Chitra");
  await chitra.page.goto("/report");
  await expect(chitra.page.getByTestId("report-send")).toBeDisabled();
  await chitra.page.getByRole("button", { name: "Possible abuse" }).click();
  await chitra.page.locator("#report-cat").selectOption({ label: "Oreo" });
  await chitra.page.locator("#report-text").fill(OBSERVATION);
  await chitra.page.getByTestId("report-helper").click();
  const helper = chitra.page.getByTestId("report-helper-result");
  await expect(helper).toBeVisible({ timeout: 120_000 });
  note("helper-source", (await helper.getAttribute("data-source")) ?? "");
  if (process.env.E2E_AI_WRITING !== "1") expect(await helper.getAttribute("data-source"), "default profile: judgement words are removed by rule, no language model").not.toBe("ai");
  const suggested = await chitra.page.locator("#report-reviewed").inputValue();
  note("helper-text", suggested);
  expect(suggested).not.toMatch(/horrible|obviously/i);
  expect(suggested).toMatch(/stone/);
  await expect(chitra.page.locator("#report-text")).toHaveValue(OBSERVATION); // original untouched
  await chitra.page.getByRole("button", { name: "Send this version" }).click();
  await chitra.page.locator("#report-precise").fill(PLACE);
  await chitra.page.getByRole("button", { name: "Urgent", exact: true }).click();
  await chitra.page.getByTestId("evidence-file").setInputFiles("tests/fixtures/gps-tagged.jpg");
  await expect(chitra.page.getByAltText("Attached photo")).toBeVisible({ timeout: 30_000 });
  await chitra.page.getByTestId("report-send").click();
  await expect(chitra.page).toHaveURL(/\/me\/reports\/[0-9a-f-]{36}\?sent=1/);
  reportUrl = new URL(chitra.page.url()).pathname;
  await expect(chitra.page.getByTestId("report-receipt")).toContainText("Reference");
  await expect(chitra.page.getByTestId("report-reviewed-text")).toHaveText(suggested);
  await chitra.page.getByText("Your original words (also kept)").click();
  await expect(chitra.page.getByText(OBSERVATION)).toBeVisible();

  // the stored evidence has no location metadata
  const src = await chitra.page.getByAltText("Photo attached to this report").getAttribute("src");
  const bytes = await (await chitra.context.request.get(src!)).body();
  expect(bytes.includes(Buffer.from("FixtureCam"))).toBe(false);
  expect(bytes.includes(Buffer.from("Exif\0\0", "latin1"))).toBe(false);

  // nothing about it reaches shared screens
  const aisha = await session(browser, "Aisha");
  await expect(aisha.page.getByText(/stone|possible abuse/i)).toHaveCount(0);
  await aisha.page.goto(reportUrl);
  await expect(aisha.page.getByText(/We couldn't find that/).first()).toBeVisible();
  expect((await aisha.context.request.get(src!)).status()).toBe(404);
  await aisha.page.goto("/me/reports");
  await expect(aisha.page.getByText("You haven't sent any reports")).toBeVisible();
  await aisha.context.close();
  await chitra.context.close();
});

test("moderators: unverified sees the report without the exact place; verified sees it; outsiders see nothing", async ({ browser }) => {
  const id = reportUrl.split("/").pop()!;
  const devi = await session(browser, "Devi"); // moderator, not verified
  await devi.page.goto("/moderation");
  // queue filters: the new report is under "New", and nothing has been referred yet
  await devi.page.getByTestId("report-filters").getByRole("link", { name: /^Referred/ }).click();
  await expect(devi.page.getByText("No open reports match that filter.")).toBeVisible();
  await devi.page.getByTestId("report-filters").getByRole("link", { name: /^New/ }).click();
  await expect(devi.page).toHaveURL(/reports=new/);
  await devi.page.getByTestId("report-queue").getByRole("link").first().click();
  await expect(devi.page).toHaveURL(new RegExp(`/moderation/reports/${id}`));
  await expect(devi.page.getByTestId("mod-report-text")).toContainText("stone");
  await expect(devi.page.getByTestId("mod-report-location")).toContainText("hidden from you");
  expect(await devi.page.content()).not.toContain(PLACE);
  await expect(devi.page.getByTestId("mod-report-evidence").getByRole("img")).toHaveCount(1);

  const mei = await session(browser, "Mei"); // moderator and verified
  await mei.page.goto(`/moderation/reports/${id}`);
  await expect(mei.page.getByTestId("mod-report-location")).toContainText(PLACE);

  const omar = await session(browser, "Omar"); // moderator elsewhere
  await omar.page.goto(`/moderation/reports/${id}`);
  await expect(omar.page.getByText(/We couldn't find that/).first()).toBeVisible();
  await omar.page.goto("/moderation");
  await expect(omar.page.getByText("No open reports.")).toBeVisible();

  // Mei starts reviewing while Devi still has the old page open
  await mei.page.getByTestId("to-reviewing").click();
  await expect(mei.page.getByTestId("transition-save")).toBeDisabled(); // a reason is required
  await mei.page.locator("#tr-reason").fill("Looking into this today");
  await mei.page.getByTestId("transition-save").click();
  await expect(mei.page.getByTestId("report-history")).toContainText("New → Reviewing");

  await devi.page.getByTestId("to-reviewing").click();
  await devi.page.locator("#tr-reason").fill("I will take it");
  await devi.page.getByTestId("transition-save").click();
  await expect(devi.page.getByText("This report changed")).toBeVisible();
  await expect(devi.page.locator("#tr-reason")).toHaveValue("I will take it"); // their typing is not lost

  // notes are internal; updates go to the reporter
  await mei.page.locator("#rm-note").fill("Internal: asked a caretaker to walk past at dusk.");
  await mei.page.getByTestId("send-note").click();
  await expect(mei.page.getByTestId("report-notes")).toContainText("asked a caretaker");
  await mei.page.locator("#rm-update").fill("Thank you. A caretaker will check on the cat this evening.");
  await mei.page.getByTestId("send-update").click();
  await expect(mei.page.getByText("Thank you. A caretaker will check on the cat this evening.")).toBeVisible();

  // a referral cannot be recorded without confirming a person made it
  await mei.page.reload();
  await mei.page.getByTestId("to-referred").click();
  await mei.page.locator("#tr-reason").fill("Passed to the animal welfare society");
  await expect(mei.page.getByTestId("transition-save")).toBeDisabled();
  await mei.page.getByTestId("referral-confirm").check();
  await mei.page.getByTestId("transition-save").click();
  await expect(mei.page.getByTestId("report-history")).toContainText("Reviewing → Referred");
  for (const s of [devi, mei, omar]) await s.context.close();
});

test("the reporter sees status and updates, never notes or reasons", async ({ page }) => {
  await signIn(page, "Chitra");
  await page.goto("/me/reports");
  await expect(page.getByTestId("my-reports")).toContainText("Referred");
  await page.goto(reportUrl);
  await expect(page.getByTestId("report-updates")).toContainText("A caretaker will check on the cat this evening.");
  const html = await page.content();
  for (const secret of ["asked a caretaker to walk past", "Looking into this today", "Passed to the animal welfare society"]) expect(html).not.toContain(secret);
});

test("verification: requested, approved by another moderator, then withdrawn — access follows at once", async ({ browser }) => {
  const ben = await session(browser, "Ben");
  const catId = await openCat(ben.page, "Mochi");
  await expect(ben.page.getByTestId("location-locked")).toBeVisible();
  await ben.page.goto("/me/verification");
  await ben.page.locator("#verify-note").fill("I feed the cats near the benches most evenings");
  await ben.page.getByTestId("verify-request").click();
  await expect(ben.page.getByTestId("verify-pending")).toBeVisible();

  const mei = await session(browser, "Mei");
  await mei.page.goto("/moderation");
  const request = mei.page.getByTestId("verification-requests").getByRole("listitem").filter({ hasText: "Ben" });
  await expect(request.getByTestId("verify-approve")).toBeDisabled(); // reason required
  await request.getByRole("textbox").fill("Known to the evening feeding group");
  await request.getByTestId("verify-approve").click();
  await expect(mei.page.getByText("Nobody is waiting.")).toBeVisible();

  await ben.page.goto(`/cats/${catId}`);
  await expect(ben.page.getByTestId("exact-location")).toBeVisible();

  const row = mei.page.getByTestId("member-list").getByRole("listitem").filter({ hasText: "Ben" });
  await row.getByTestId("verify-revoke-open").click();
  await row.getByRole("textbox").fill("Asked to step back for now");
  await row.getByTestId("verify-revoke").click();
  await expect(row).toContainText("Withdrawn");
  await ben.page.reload();
  await expect(ben.page.getByTestId("location-locked")).toBeVisible();
  await expect(ben.page.getByTestId("exact-location")).toHaveCount(0);
  await expect(mei.page.getByTestId("audit-list")).toContainText("verification revoked");
  await ben.context.close();
  await mei.context.close();
});

test("merge duplicates: preview, confirm, and the old profile redirects", async ({ browser }) => {
  const aisha = await session(browser, "Aisha");
  await aisha.page.goto("/cats/new");
  await aisha.page.locator("#name").fill("Pep");
  await aisha.page.locator("#coat").fill("Grey tabby");
  await aisha.page.getByRole("button", { name: "Add cat" }).click();
  await expect(aisha.page).toHaveURL(/\/cats\/[0-9a-f-]{36}/);
  const dupId = aisha.page.url().match(/cats\/([0-9a-f-]{36})/)![1];
  await aisha.page.goto(`/cats/${dupId}/log?action=seen`);
  await aisha.page.getByTestId("save-log").click();
  await expect(aisha.page).toHaveURL(/\?saved=1/);

  const mei = await session(browser, "Mei");
  await mei.page.goto("/moderation/merge");
  await mei.page.locator("#merge-source").selectOption({ label: "Pep" });
  await mei.page.locator("#merge-target").selectOption({ label: "Pepper" });
  await mei.page.getByTestId("merge-preview").click();
  const summary = mei.page.getByTestId("merge-summary");
  await expect(summary).toContainText("1 care log");
  await expect(summary).not.toContainText(/report/i); // confidential totals are never shown
  await expect(mei.page.getByTestId("merge-go")).toBeDisabled();
  await mei.page.getByTestId("merge-confirm").check();
  await mei.page.getByTestId("merge-go").click();
  await expect(mei.page).toHaveURL(/\/cats\/[0-9a-f-]{36}\?merged=1/);
  await expect(mei.page.getByRole("heading", { level: 1 })).toContainText("Pepper");
  await expect(mei.page.getByRole("link", { name: /Aisha saw/ }).first()).toBeVisible(); // the duplicate's history moved across

  await aisha.page.goto(`/cats/${dupId}`);
  await expect(aisha.page).toHaveURL(/merged_from=1/);
  await expect(aisha.page.getByText("That profile was merged into this one")).toBeVisible();
  await aisha.page.goto("/cats");
  await expect(aisha.page.getByTestId("cat-grid").getByRole("link")).toHaveCount(6);
  await aisha.context.close();
  await mei.context.close();
});

test("portrait crop: a moderator moves the crop, the small portrait really changes, and it stays free of metadata", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, "Mei");
  const id = await openCat(page, "Pepper");
  await page.goto(`/cats/${id}/edit`);
  const crop = page.getByTestId("portrait-crop");
  await expect(crop).toBeVisible();
  await expect(page.getByTestId("crop-save")).toBeEnabled({ timeout: 30_000 }); // the photo's proportions have loaded
  const thumbUrl = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="crop-preview-96"]') as HTMLElement;
    return (el.style.backgroundImage.match(/url\("?([^")]+)"?\)/)?.[1] ?? "").replace("s=medium", "s=thumb");
  });
  expect(thumbUrl).toContain("/api/media/");
  const before = await (await page.request.get(thumbUrl)).body();
  // sliders work from the keyboard: move the crop to the left and make it tighter
  await page.locator("#crop-x").focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowLeft");
  await page.locator("#crop-size").focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowLeft");
  await page.getByTestId("crop-save").click();
  await expect(crop.getByText("Crop saved.")).toBeVisible({ timeout: 30_000 });
  const after = await (await page.request.get(thumbUrl)).body();
  expect(after.equals(before)).toBe(false);
  expect(after.includes(Buffer.from("Exif\0\0", "latin1"))).toBe(false);
  // someone who neither added the cat nor moderates cannot change it, even by calling the control's page
  const ben = page.context().browser()!;
  const other = await session(ben, "Ben");
  await other.page.goto(`/cats/${id}/edit`);
  await expect(other.page.getByTestId("portrait-crop")).toHaveCount(0);
  await other.context.close();
});

test("a moderator hides a cat from the map: the marker goes, the list says Area hidden, and it can be put back", async ({ browser }) => {
  test.setTimeout(180_000);
  const mei = await session(browser, "Mei");
  const ben = await session(browser, "Ben");
  await expect(ben.page.getByTestId("marker-Ginger")).toBeVisible();
  const id = await openCat(mei.page, "Ginger");
  const control = mei.page.getByTestId("map-visibility");
  await control.locator("#map-reason").fill("Demo: resting after a vet visit");
  await control.getByRole("button", { name: "Hide from the map" }).click();
  await expect(control).toContainText("hidden from the map");
  // Ben's map follows without a reload; the cat is still in the list, without an area, and can be chosen from there
  await expect(ben.page.getByTestId("marker-Ginger")).toHaveCount(0, { timeout: 10_000 });
  await expect(ben.page.locator('[data-testid^="cluster-"]').filter({ hasText: "Chong Pang" })).toHaveCount(0); // nor is its area marked by a cluster
  await ben.page.getByRole("button", { name: "List", exact: true }).click();
  await expect(ben.page.getByTestId("home-list").getByTestId("row-Ginger")).toContainText("Area hidden");
  await expect(ben.page.getByTestId("home-list").getByTestId("row-Ginger")).not.toContainText("Chong Pang");
  await ben.page.getByTestId("home-list").getByTestId("row-Ginger").click();
  await expect(ben.page.getByTestId("cat-sheet").getByTestId("cat-area")).toHaveText("Area hidden");
  await expect(ben.page.getByTestId("cat-sheet").getByRole("button", { name: "Feed", exact: true })).toBeVisible(); // care is still possible
  // an ordinary member has no such control
  await ben.page.goto(`/cats/${id}`);
  await expect(ben.page.getByTestId("map-visibility")).toHaveCount(0);
  // and back
  await control.locator("#map-reason").fill("Demo: back to normal");
  await control.getByRole("button", { name: "Show on the map again" }).click();
  await expect(control).toContainText("appears on the map");
  await ben.page.goto("/");
  await expect(ben.page.getByTestId("marker-Ginger")).toBeVisible();
  await selectCat(ben.page, "Ginger");
  await expect(ben.page.getByTestId("cat-sheet").getByTestId("cat-area")).toHaveText("Chong Pang");
  await mei.context.close();
  await ben.context.close();
});

test("Community tab: the weekly list, requests, photos and recent care for members; review for moderators only; a labelled simulated week for a guest", async ({ browser }) => {
  const ben = await session(browser, "Ben");
  await homeReady(ben.page);
  await mainNav(ben.page).getByRole("link", { name: "Community" }).click(); // one tap from any tab
  await expect(ben.page).toHaveURL(/\/community$/);
  await expect(ben.page.getByRole("heading", { level: 1, name: "Community" })).toBeVisible();
  await expect(ben.page.locator("main")).toContainText("What Yishun is doing together.");
  // the shared weekly list is a sentence with a real list behind it; no ranking, totals per person or countdown
  const together = ben.page.getByTestId("yishun-together");
  if (GAME_ON) {
    await expect(together.getByRole("heading", { name: "Yishun together" })).toBeVisible();
    await expect(together.getByTestId("together-line")).toHaveText(/request/);
  } else await expect(together).toHaveCount(0); // the weekly list belongs to the game; requests themselves do not
  await expect(ben.page.locator("main")).not.toContainText(/%|leaderboard|rank|streak|points|top helper|hurry/i);
  await expect(ben.page.getByTestId("guest-together")).toHaveCount(0);
  await expect(ben.page.getByTestId("community-requests")).toContainText("Requests");
  await expect(ben.page.getByTestId("community-photos")).toContainText("Shared photos from Yishun");
  await expect(ben.page.getByTestId("community-review")).toHaveCount(0); // not a moderator
  // recent care is the shared record: who did what for which cat, each line opening that log
  const activity = ben.page.getByTestId("community-activity");
  await expect(activity.getByRole("link").first()).toBeVisible();
  expect(await activity.getByRole("link").count()).toBeLessThanOrEqual(8);
  await expect(activity.getByRole("link").first()).toHaveAttribute("href", /^\/logs\/[0-9a-f-]{36}$/);
  // nothing confidential is in it: the report sent earlier in this file never appears on a shared screen
  await expect(ben.page.locator("main")).not.toContainText(/stone|possible abuse/i);
  await ben.page.getByTestId("community-requests").click();
  await expect(ben.page).toHaveURL(/\/tasks$/);
  await expect(ben.page.getByRole("heading", { level: 1, name: "Requests" })).toBeVisible();
  await expect(mainNav(ben.page).getByRole("link", { name: "Community" })).toHaveAttribute("aria-current", "page");
  await ben.page.goBack();
  await ben.page.getByTestId("community-photos").click();
  await expect(ben.page).toHaveURL(/\/photos$/);
  await expect(ben.page.getByTestId("photo-feed")).toBeVisible();
  await expect(mainNav(ben.page).getByRole("link", { name: "Community" })).toHaveAttribute("aria-current", "page");

  const mei = await session(browser, "Mei"); // a moderator also sees what is waiting for a second pair of eyes
  await mei.page.goto("/community");
  await expect(mei.page.getByTestId("community-review")).toContainText("Answers to review");
  await mei.page.getByTestId("community-review").click();
  await expect(mei.page).toHaveURL(/\/tasks\/review$/);

  const omar = await session(browser, "Omar"); // another neighbourhood: none of Yishun's care, cats or names
  await omar.page.goto("/community");
  await expect(omar.page.getByRole("heading", { level: 1, name: "Community" })).toBeVisible();
  await expect(omar.page.locator("main")).not.toContainText(/Yishun|Mochi|Kopi|Oreo|Ginger|Pepper|Kaya|Aisha|Ben\b|Chitra/);

  // a guest: the same screen says plainly that its week is simulated, and offers no request or review tools
  const g = await guestSession(browser);
  await g.page.goto("/community");
  const sim = g.page.getByTestId("guest-together");
  if (GAME_ON) {
    await expect(sim).toHaveAttribute("data-done", "2");
    await expect(sim.getByTestId("fiction-tag")).toHaveText("Simulated week");
    await expect(sim.getByTestId("together-line")).toHaveText("Simulated week: 2 of 5 demo requests done. 2 by fictional neighbours, none by you yet.");
  } else await expect(sim).toHaveCount(0);
  await expect(g.page.getByTestId("yishun-together")).toHaveCount(0);
  await expect(g.page.getByTestId("community-requests")).toHaveCount(0);
  await expect(g.page.getByTestId("community-review")).toHaveCount(0);
  await expect(g.page.getByTestId("community-photos")).toContainText("The demo's shared photo wall");
  for (const s of [ben, mei, omar, g]) await s.context.close();
});
