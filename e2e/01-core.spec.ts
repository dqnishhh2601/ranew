// Gate 1 in a real browser: sign-in, Today, three-tap feed, a second session updating within five seconds,
// follow-ups, search and filters, exact-location permissions, and sign-out.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, openCat, session, signIn } from "./helpers";


test("signed-out visitors are sent to sign-in and see no neighbourhood data", async ({ page, request }) => {
  await page.goto("/cats");
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByText("Mochi")).toHaveCount(0);
  expect((await request.get("/api/revision")).status()).toBe(401);
  expect((await request.get("/api/media/00000000-0000-4000-8000-000000000000")).status()).toBe(401);
  expect((await request.get("/api/health")).ok()).toBe(true);
});

test("a new neighbour signs up, joins with an invite code, and can reset a forgotten password", async ({ page }) => {
  // throwaway account for this run; the passwords are random and never leave the test
  const email = `farah-${Date.now()}@example.test`;
  const first = `Aa1-${randomUUID()}`, second = `Bb2-${randomUUID()}`;
  await page.goto("/sign-up");
  await page.locator("#name").fill("Farah");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(first);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/join/);

  // signed in but not a member yet: no neighbourhood content
  await page.goto("/cats");
  await expect(page).toHaveURL(/\/join/);
  await page.locator("#code").fill("NOT-A-REAL-CODE");
  await page.getByRole("button", { name: "Join neighbourhood" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That invite code is not valid" })).toBeVisible();
  await page.locator("#code").fill("WILLOW-DEMO");
  await page.getByRole("button", { name: "Join neighbourhood" }).click();
  await expect(page.getByTestId("summary-headline")).toBeVisible();
  await expect(page.locator("main").getByText("Willow Court (demo)").first()).toBeVisible();

  // a new member is not verified: exact spots stay locked
  await openCat(page, "Mochi");
  await expect(page.getByTestId("location-locked")).toBeVisible();
  await page.goto("/me");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/signed_out=1/);

  // forgotten password: the answer is the same whether or not the account exists
  await page.goto("/recover");
  await page.locator("#email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(/If that email has an account/)).toBeVisible();
  // there is no mail provider: the link goes to a local outbox file (see docs/deployment.md)
  const token = readFileSync(".data/outbox.log", "utf8").trim().split("\n").pop()!.match(/token=([\w-]+)/)![1];
  await page.goto(`/reset?token=${token}`);
  await page.locator("#password").fill(second);
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page).toHaveURL(/reset=1/);

  await page.locator("#email").fill(email);
  await page.locator("#password").fill(first); // the old password no longer works
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator('main [role="alert"]').first()).toBeVisible();
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(second);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByTestId("summary-headline")).toBeVisible();

  // the reset link works once
  await page.goto(`/reset?token=${token}`);
  await page.locator("#password").fill(`Cc3-${randomUUID()}`);
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page.locator('main [role="alert"]').first()).toBeVisible();
});

test("Today shows the seeded picture: who needs attention and why", async ({ page }) => {
  await signIn(page, "Aisha");
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  await expect(page.getByTestId("summary-headline")).toHaveText("3 of 6 cats could use a neighbour's attention.");
  const reasons = page.getByTestId("summary-reasons");
  await expect(reasons).toContainText("1 with an open follow-up");
  await expect(reasons).toContainText("1 not seen lately");
  await expect(reasons).toContainText("1 with no feeding logged today");
  await expect(page.getByText("Not seen for 4 days").first()).toBeVisible();
});

test("Ben logs a feed in three taps and Aisha's open screen updates within five seconds", async ({ browser }) => {
  const aisha = await session(browser, "Aisha");
  const ben = await session(browser, "Ben");
  await expect(aisha.page.getByTestId("summary-headline")).toContainText("3 of 6");

  // tap 1: the suggested action on the Today card (Fed is pre-selected)
  await ben.page.getByRole("link", { name: "Log a feeding" }).click();
  await expect(ben.page.getByRole("button", { name: "Fed", exact: true })).toHaveAttribute("aria-pressed", "true");
  // "Yes, I saw Mochi" is pre-selected for a manual log and is spelled out in the review line before saving
  await expect(ben.page.getByRole("button", { name: "Yes, I saw Mochi" })).toHaveAttribute("aria-pressed", "true");
  // tap 2: how much
  await ben.page.getByRole("button", { name: "½ can" }).click();
  await expect(ben.page.getByTestId("log-review")).toContainText("saw Mochi");
  // tap 3
  await ben.page.getByTestId("save-log").click();
  await expect(ben.page).toHaveURL(/\/cats\/[0-9a-f-]{36}\?saved=/);
  await expect(ben.page.getByText(/care logs? recorded/i)).toBeVisible();

  // Aisha did not touch her screen
  await expect(aisha.page.getByTestId("summary-headline")).toContainText("2 of 6", { timeout: 5000 });
  await expect(aisha.page.getByText("Ben fed Mochi")).toBeVisible();
  await aisha.context.close();
  await ben.context.close();
});

test("a second feeding soon after a neighbour's shows a warning first, and the choice is counted", async ({ browser }) => {
  const aisha = await session(browser, "Aisha");
  const id = await openCat(aisha.page, "Mochi"); // Ben fed Mochi a moment ago
  await aisha.page.goto(`/cats/${id}/log?action=fed`);
  await expect(aisha.page.getByText("Mochi was fed recently")).toBeVisible();
  await expect(aisha.page.getByTestId("save-log")).toHaveText("Save anyway");
  await aisha.page.getByRole("link", { name: "Cancel" }).click(); // she decides not to
  await aisha.context.close();

  const mei = await session(browser, "Mei");
  await mei.page.goto("/moderation");
  await expect(mei.page.getByText("Repeat-feeding warnings shown")).toBeVisible();
  await expect(mei.page.getByText("Fed anyway after a warning")).toHaveCount(0);
  await mei.context.close();
});

test("a double tap on Save records one log, not two", async ({ page }) => {
  await signIn(page, "Ben");
  const id = await openCat(page, "Pepper");
  await page.goto(`/cats/${id}/log?action=water`);
  await page.getByRole("button", { name: "No, didn't see" }).click();
  await page.getByTestId("save-log").dblclick();
  await expect(page).toHaveURL(/\?saved=1/);
  await expect(page.getByRole("link", { name: /Ben gave water/ })).toHaveCount(1); // the profile omits the cat name
});

test("a follow-up is claimed once and everyone sees who has it", async ({ browser }) => {
  const aisha = await session(browser, "Aisha");
  const ben = await session(browser, "Ben");
  await ben.page.getByRole("button", { name: "I'll check" }).click();
  await expect(ben.page.getByText("You said you'll check")).toBeVisible();
  await expect(aisha.page.getByText("Ben said they'll check")).toBeVisible({ timeout: 5000 });
  await expect(aisha.page.getByRole("button", { name: "I'll check" })).toHaveCount(0);
  await aisha.context.close();
  await ben.context.close();
});

test("search and filters narrow the cat grid", async ({ page }) => {
  await signIn(page, "Aisha");
  await page.goto("/cats");
  const grid = page.getByTestId("cat-grid");
  await expect(grid.getByRole("link")).toHaveCount(6);
  await page.getByPlaceholder("Name, nickname, coat or markings").fill("tux");
  await expect(grid.getByRole("link")).toHaveCount(1);
  await expect(grid).toContainText("Oreo");
  await page.getByPlaceholder("Name, nickname, coat or markings").fill("zzzz");
  await expect(page.getByText(/No cats match/i)).toBeVisible();
  // clearing the box and tapping a filter straight away: neither change may undo the other
  await page.getByPlaceholder("Name, nickname, coat or markings").fill("");
  await page.getByRole("button", { name: /Not seen/ }).click();
  await expect(grid.getByRole("link")).toHaveCount(1);
  await expect(grid).toContainText("Oreo");
  await expect(page).toHaveURL(/\/cats\?status=not_seen$/);
  // and the other way round: a filter is on, then a quick search
  await page.getByPlaceholder("Name, nickname, coat or markings").fill("mochi");
  await expect(page.getByText(/No cats match/i)).toBeVisible(); // Mochi is not "Not seen"
  await expect(page).toHaveURL(/q=mochi/);
  await expect(page).toHaveURL(/status=not_seen/);
});

test("exact spots: shown to a verified caretaker, locked for everyone else", async ({ browser }) => {
  const aisha = await session(browser, "Aisha");
  await openCat(aisha.page, "Mochi");
  await expect(aisha.page.getByTestId("exact-location")).toBeVisible();
  const spot = (await aisha.page.getByTestId("exact-location").innerText()).split("\n").find((l) => l.length > 12)!;

  for (const who of ["Ben", "Devi"] as const) { // an unverified member, and a moderator who is not verified
    const s = await session(browser, who);
    await openCat(s.page, "Mochi");
    await expect(s.page.getByTestId("location-locked")).toBeVisible();
    await expect(s.page.getByTestId("exact-location")).toHaveCount(0);
    expect(await s.page.content()).not.toContain(spot);
    await s.context.close();
  }
  await aisha.context.close();
});

test("another neighbourhood cannot open this neighbourhood's cats or photos", async ({ browser }) => {
  const aisha = await session(browser, "Aisha");
  const catId = await openCat(aisha.page, "Mochi");
  const img = await aisha.page.locator('img[src*="/api/media/"]').first().getAttribute("src");
  expect((await aisha.context.request.get(img!)).status()).toBe(200);

  const omar = await session(browser, "Omar");
  await omar.page.goto(`/cats/${catId}`);
  await expect(omar.page.getByText(/We couldn't find that/).first()).toBeVisible();
  await expect(omar.page.getByText("Mochi")).toHaveCount(0);
  expect((await omar.context.request.get(img!)).status()).toBe(404);
  await aisha.context.close();
  await omar.context.close();
});

test("a session that ends keeps the draft on screen and asks to sign in again @webkit", async ({ browser }) => {
  const s = await session(browser, "Chitra");
  const id = await openCat(s.page, "Kaya");
  await s.page.goto(`/cats/${id}/log?action=seen`);
  await s.context.clearCookies();
  await s.page.getByTestId("save-log").click();
  await expect(s.page.getByText("Not saved")).toBeVisible();
  await expect(s.page.getByRole("link", { name: /Sign in in a new tab/ })).toBeVisible();
  await expect(s.page.getByRole("button", { name: "Seen", exact: true })).toHaveAttribute("aria-pressed", "true"); // draft intact
  await s.context.close();
});

test("signing out clears access, including the back button and cached images @webkit", async ({ page }) => {
  await signIn(page, "Aisha");
  await page.goto("/cats");
  const img = await page.locator('img[src*="/api/media/"]').first().getAttribute("src");
  await page.goto("/me");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.goBack();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.goto("/cats");
  await expect(page).toHaveURL(/\/sign-in/);
  expect((await page.request.get(img!)).status()).toBe(401);
  expect(await page.evaluate(() => Object.keys(localStorage).length + Object.keys(sessionStorage).length)).toBe(0);
});

test("core loop on WebKit: sign in, open a cat, log a sighting @webkit", async ({ page }) => {
  await signIn(page, "Chitra");
  await expect(page.getByTestId("summary-headline")).toBeVisible();
  const id = await openCat(page, "Ginger");
  await page.getByTestId("log-care").click();
  await page.getByRole("button", { name: "Seen", exact: true }).click();
  await page.getByTestId("save-log").click();
  await expect(page).toHaveURL(new RegExp(`/cats/${id}\\?saved=`));
  await expect(page.getByRole("link", { name: /Chitra saw/ }).first()).toBeVisible();
});
