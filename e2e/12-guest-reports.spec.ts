// A visitor with no account reports a concern, a verified caretaker takes it, goes to check and answers, and the
// visitor reads the answer. Several sessions, each checked for what it must NOT see as well as what it must.
import type { Page } from "@playwright/test";
import { expect, guestSession, homeReady, session, test } from "./helpers";

// Both browser engines run against one database, one after the other: each sends its own wording so that the
// second run never mistakes the first run's answered report for its own.
const text = () => `The brown tabby was holding one front paw off the ground near the shelter this ${test.info().project.name === "webkit" ? "morning" : "evening"}.`;
const ABUSE = "I saw someone throw a slipper at the cats by the car park last night.";
const shot = (page: Page, name: string) =>
  test.info().project.name === "chromium" ? page.screenshot({ path: `docs/evidence/v3/reports/${name}.png`, animations: "disabled" }) : Promise.resolve();

test("guest report: sent in words, taken and answered by a verified caretaker, and the guest reads the answer @webkit", async ({ browser }) => {
  test.setTimeout(300_000);
  const TEXT = text();
  const g = await guestSession(browser);
  await homeReady(g.page);
  await g.page.getByTestId("marker-Kopi").click();
  await g.page.getByTestId("cat-sheet").getByRole("link", { name: "Report", exact: true }).click();
  await expect(g.page).toHaveURL(/\/report\?cat=/);
  const send = g.page.getByTestId("report-send");
  await expect(send).toBeDisabled();
  // contact details are stopped before sending, with a reason
  await g.page.locator("#report-text").fill("Kopi is limping, call me on 9123 4567.");
  await expect(g.page.locator("#report-text-error")).toContainText("phone number");
  await expect(send).toBeDisabled();
  await g.page.locator("#report-text").fill(TEXT);
  await expect(g.page.locator("#report-text-error")).toHaveCount(0);
  await g.page.getByRole("button", { name: "Urgent", exact: true }).click();
  await shot(g.page, "01-guest-form");
  await send.click();
  await expect(g.page).toHaveURL(/\/me\/reports\/[0-9a-f-]{36}\?sent=1/);
  const reportUrl = g.page.url().split("?")[0];
  await expect(g.page.getByTestId("report-receipt")).toContainText("caretakers and moderators");
  await expect(g.page.getByTestId("report-status-line")).toHaveText("Received. No caretaker has taken it yet.");
  await expect(g.page.getByTestId("report-reviewed-text")).toHaveText(TEXT);
  await shot(g.page, "02-guest-receipt");

  // another guest and an unverified member see nothing of it
  const other = await guestSession(browser);
  await other.page.goto("/me/reports");
  await expect(other.page.getByText("You haven't sent any reports")).toBeVisible();
  await other.page.goto(reportUrl);
  await expect(other.page.getByText(/We couldn't find that/).first()).toBeVisible();
  await other.context.close();
  const ben = await session(browser, "Ben");
  await ben.page.goto("/community");
  await expect(ben.page.getByTestId("community-requests")).toBeVisible();
  await expect(ben.page.getByTestId("community-guest-reports")).toHaveCount(0);
  await ben.page.goto("/reports");
  await expect(ben.page.getByText("For verified caretakers")).toBeVisible();
  expect(await ben.page.content()).not.toContain("front paw");
  await ben.context.close();

  // a verified caretaker finds it from Community and takes it
  const aisha = await session(browser, "Aisha");
  await aisha.page.goto("/community");
  await expect(aisha.page.getByTestId("community-guest-reports")).toContainText("waiting for a caretaker");
  await aisha.page.getByTestId("community-guest-reports").click();
  await expect(aisha.page).toHaveURL(/\/reports$/);
  const card = aisha.page.getByTestId("guest-reports").getByRole("listitem").filter({ hasText: TEXT });
  await expect(card).toContainText("Kopi");
  await expect(card).toContainText("Urgent");
  await expect(card).toContainText("Waiting for a caretaker");
  // an urgent report nobody has taken is first in the list
  await expect(aisha.page.getByTestId("guest-reports").getByRole("listitem").first()).toContainText(TEXT);
  await shot(aisha.page, "03-caretaker-list");
  await card.getByTestId("check-take").click();
  await expect(card).toContainText("You're checking");
  await expect(card.getByTestId("check-done")).toBeDisabled(); // an outcome has to be chosen

  // a second caretaker sees who has it and cannot take it over
  const mei = await session(browser, "Mei");
  await mei.page.goto("/reports");
  const meiCard = mei.page.getByTestId("guest-reports").getByRole("listitem").filter({ hasText: TEXT });
  await expect(meiCard).toContainText("Aisha is checking");
  await expect(meiCard.getByTestId("check-take")).toHaveCount(0);
  await expect(meiCard.getByTestId("check-done")).toHaveCount(0);

  // the guest is told, without a name
  await g.page.goto(reportUrl);
  await expect(g.page.getByTestId("report-status-line")).toHaveText("A caretaker has taken your report and is going to check.");
  await expect(g.page.getByTestId("report-updates").getByRole("listitem")).toHaveText([/A caretaker has read your report and is going to check on Kopi\./]);
  expect(await g.page.content()).not.toContain("Aisha");

  // the caretaker records what they found
  await card.getByTestId("check-needs_care").click();
  await expect(card.getByTestId("check-tells")).toContainText("caretakers are following up");
  await card.getByTestId("check-done").click();
  const answered = aisha.page.getByTestId("guest-reports-answered").getByRole("listitem").filter({ hasText: TEXT });
  await expect(answered).toContainText("Checked: care is needed");
  await expect(answered.getByRole("link", { name: /open a follow-up from Kopi's page/ })).toHaveAttribute("href", /\/cats\/[0-9a-f-]{36}/);
  await expect(aisha.page.getByTestId("guest-reports").getByRole("listitem").filter({ hasText: TEXT })).toHaveCount(0);
  await shot(aisha.page, "04-caretaker-answered");

  await g.page.reload();
  await expect(g.page.getByTestId("report-status-line")).toHaveText("A caretaker went to check. What they found is below.");
  await expect(g.page.getByTestId("report-updates").getByRole("listitem")).toHaveCount(2);
  await expect(g.page.getByTestId("report-updates").getByRole("listitem").last()).toContainText("agrees that care is needed");
  await expect(g.page.getByText("Checked: care is needed")).toBeVisible();
  await shot(g.page, "05-guest-answer");

  // nothing about it reached the map: Kopi's pin and sheet are what they were, for the guest and for a neighbour
  await g.page.goto("/");
  await homeReady(g.page);
  expect(await g.page.content()).not.toContain("front paw");

  // the moderator sees it labelled as a guest's, with the caretaker's answer, and closes it
  await mei.page.goto("/moderation");
  const row = mei.page.getByTestId("report-queue").getByRole("listitem").filter({ hasText: TEXT });
  await expect(row).toContainText("From a guest");
  await expect(row).toContainText("Checked: care is needed");
  await row.getByRole("link").click();
  await expect(mei.page.getByTestId("mod-check")).toContainText("Checked: care is needed");
  await expect(mei.page.getByTestId("mod-check").getByTestId("report-check")).toHaveCount(0); // already answered
  await mei.page.getByTestId("to-closed").click();
  await mei.page.locator("#tr-reason").fill("A caretaker is following up with care");
  await mei.page.getByTestId("transition-save").click();
  await expect(mei.page.getByTestId("report-history")).toContainText("Reviewing → Closed");
  await g.page.goto(reportUrl);
  await expect(g.page.getByTestId("report-status-line")).toHaveText("The moderators have finished with this report.");

  await g.context.close();
  await aisha.context.close();
  await mei.context.close();
});

test("guest report: a possible-abuse report goes to moderators only, and the guest is told so", async ({ browser }) => {
  test.setTimeout(240_000);
  const g = await guestSession(browser);
  await g.page.goto("/report");
  await g.page.getByRole("button", { name: "Possible abuse" }).click();
  await expect(g.page.getByTestId("report-type-help")).toContainText("Only moderators read this kind");
  await g.page.locator("#report-text").fill(ABUSE);
  await expect(g.page.locator("#report-text-error")).toHaveCount(0); // what a shared note would refuse is what a report is for
  await g.page.getByTestId("report-send").click();
  await expect(g.page).toHaveURL(/\/me\/reports\/[0-9a-f-]{36}\?sent=1/);
  await expect(g.page.getByTestId("report-receipt")).toContainText("moderators only");
  await expect(g.page.getByTestId("report-status-line")).toHaveText("Received. A moderator hasn't opened it yet.");
  await expect(g.page.getByText("Waiting for a caretaker")).toHaveCount(0);

  const aisha = await session(browser, "Aisha"); // verified caretaker, not a moderator
  await aisha.page.goto("/reports");
  await expect(aisha.page.getByTestId("reports-how")).toBeVisible();
  expect(await aisha.page.content()).not.toContain("slipper");
  await aisha.context.close();

  const devi = await session(browser, "Devi"); // moderator
  await devi.page.goto("/moderation");
  const row = devi.page.getByTestId("report-queue").getByRole("listitem").filter({ hasText: "slipper" });
  await expect(row).toContainText("From a guest");
  await expect(row).not.toContainText("Waiting for a caretaker");
  await row.getByRole("link").click();
  await expect(devi.page.getByTestId("mod-check-none")).toContainText("stays with moderators");
  await expect(devi.page.getByTestId("report-check")).toHaveCount(0);
  await devi.context.close();
  await g.context.close();
});
