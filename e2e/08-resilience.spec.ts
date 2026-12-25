// Things that go wrong outdoors, and the release rules about them: the connection drops while saving, the text is
// set to twice its size, and a cat has a very long name. Runs late because it adds a cat to the shared demo data.
// The guest game's own file (10-guest-game.spec.ts) runs after it and uses only a guest's separate sandbox.
import { expect, homeReady, mainNav, NAV, openCat, selectCat, session, test, waitForApp } from "./helpers";

const noSidewaysScroll = async (page: import("@playwright/test").Page, what: string) => {
  const found = await page.evaluate(() => {
    const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (over <= 1) return { over, who: [] as string[] };
    // name the innermost elements that stick out, so a failure says what to fix
    const out = [...document.querySelectorAll<HTMLElement>("body *")].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && !el.closest("[data-scroll-x]"));
    const inner = out.filter((el) => !out.some((o) => o !== el && el.contains(o)));
    return { over, who: inner.slice(0, 5).map((el) => `<${el.tagName.toLowerCase()} class="${el.className.toString().slice(0, 70)}"> ${(el.textContent ?? "").trim().slice(0, 40)}`) };
  });
  expect(found.over, `${what}: sideways scrolling, caused by ${found.who.join(" | ")}`).toBeLessThanOrEqual(1);
};

test("offline: a save that cannot reach the server says so, keeps the choice, and a retry writes exactly one log", async ({ browser }) => {
  test.setTimeout(180_000);
  const ben = await session(browser, "Ben");
  const page = ben.page;
  const id = await openCat(page, "Pepper");
  const mine = page.getByRole("link", { name: /Ben saw/ });
  await expect(page.locator("h1")).toContainText("Pepper");
  const before = await mine.count();
  await page.goto("/");
  await homeReady(page);
  await selectCat(page, "Pepper");
  const sheet = page.getByTestId("cat-sheet");
  await sheet.getByRole("button", { name: "Sighting", exact: true }).click();
  await sheet.locator("select").selectOption({ label: "Yishun Park" });

  await ben.context.setOffline(true);
  await sheet.getByRole("button", { name: "Save sighting" }).click();
  await expect(sheet.getByRole("alert")).toContainText("didn't save", { timeout: 30_000 });
  await expect(page.getByTestId("saved-bar")).toHaveCount(0); // success is never shown before the server has answered
  await expect(sheet.locator("select")).toHaveValue(/.+/); // the area they chose is still there
  await expect(sheet.locator("select option:checked")).toHaveText("Yishun Park");

  await ben.context.setOffline(false);
  await sheet.getByRole("button", { name: "Try again" }).click(); // the same button, renamed after a failure
  await expect(page.getByTestId("saved-bar")).toContainText("Pepper seen", { timeout: 30_000 });
  // one log, not two: the retry reused the same request id
  await page.goto(`/cats/${id}`);
  await expect(mine).toHaveCount(before + 1);
  await ben.context.close();
});

test("text at twice its size: every Home action is still reachable and nothing scrolls sideways", async ({ browser }) => {
  test.setTimeout(240_000);
  const aisha = await session(browser, "Aisha", { viewport: { width: 390, height: 844 } });
  const page = aisha.page;
  // A deliberately harsh stand-in for "text at 200%": every size in this app is in rem, so doubling the root size
  // doubles text AND controls on an unchanged 390px screen. (Browser zoom, the usual way to reach 200%, also
  // widens the layout viewport; the 320px and landscape checks cover that.)
  await page.addInitScript(() => { document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; }); });
  await page.goto("/");
  await homeReady(page);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe("32px");
  await noSidewaysScroll(page, "Home");
  await expect(page.getByTestId("needs-help-filter")).toBeInViewport();
  // all five destinations are still on screen and tappable
  expect((await mainNav(page).getByRole("link").allInnerTexts()).map((t) => t.trim())).toEqual([...NAV]);
  for (const name of NAV) {
    await expect(mainNav(page).getByRole("link", { name, exact: true }), `${name} in the navigation`).toBeInViewport({ ratio: 0.99 });
  }
  // the map's own shortcuts and Aisha's card tray are still on screen too
  await expect(page.getByTestId("home-report")).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByTestId("continue-collection")).toBeInViewport({ ratio: 0.9 });
  // the title wraps rather than sliding under the Map / List switch
  const overlap = await page.evaluate(() => {
    const h = document.querySelector("h1")!.getBoundingClientRect(), g = document.querySelector('[aria-label="Show cats as"]')!.getBoundingClientRect();
    return Math.max(0, Math.min(h.right, g.right) - Math.max(h.left, g.left)) > 1 && Math.max(0, Math.min(h.bottom, g.bottom) - Math.max(h.top, g.top)) > 1;
  });
  expect(overlap, "the title and the Map / List switch overlap").toBe(false);
  await selectCat(page, "Mochi"); // through her area's cluster, which must also work at this size
  const sheet = page.getByTestId("cat-sheet");
  for (const name of ["Feed", "Sighting", "Report"]) {
    const b = sheet.getByRole("button", { name, exact: true }).or(sheet.getByRole("link", { name, exact: true }));
    await b.scrollIntoViewIfNeeded();
    await expect(b, `${name} at 200% text`).toBeInViewport({ ratio: 0.9 });
  }
  await expect(sheet.getByTestId("cat-reason")).toBeVisible();
  await noSidewaysScroll(page, "Home with a cat selected");
  await sheet.getByRole("button", { name: "Feed", exact: true }).click();
  const confirm = sheet.getByRole("button", { name: "Confirm fed" });
  await confirm.scrollIntoViewIfNeeded();
  await expect(confirm).toBeInViewport({ ratio: 0.9 });
  await page.screenshot({ path: "docs/evidence/release/home/home-390-text-200.png" });
  for (const [url, what] of [["/cats", "Cats"], ["/scan", "Scan"], ["/collection", "Collection"], ["/community", "Community"], ["/report", "Report"], ["/me", "Profile"]] as const) {
    await page.goto(url);
    await expect(page.locator("h1").first()).toBeVisible();
    await noSidewaysScroll(page, what);
    for (const name of NAV) await expect(mainNav(page).getByRole("link", { name, exact: true }), `${name} in the navigation on ${what}`).toBeInViewport({ ratio: 0.99 });
  }
  // a card at twice the text size: the card, its reason and the way back are all reachable
  await page.goto("/collection");
  await page.getByTestId("front-card").click();
  await page.waitForURL(/\/collection\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("fieldbook-card").first()).toBeVisible();
  await expect(page.getByTestId("fieldbook-why")).toBeVisible();
  await noSidewaysScroll(page, "a card");
  await aisha.context.close();
});

test("a very long name wraps or shortens on every screen that shows it, at 320px", async ({ browser }) => {
  test.setTimeout(240_000);
  const name = "Supercalifragilisticexpialidocious-Meowz"; // 40 characters, the most a name can hold, with one break point
  const aisha = await session(browser, "Aisha", { viewport: { width: 320, height: 640 } });
  const page = aisha.page;
  await page.goto("/cats/new");
  await page.locator("#name").fill(name);
  await page.getByRole("button", { name: "Add cat" }).click();
  await expect(page).toHaveURL(/\/cats\/[0-9a-f-]{36}/);
  const id = page.url().match(/cats\/([0-9a-f-]{36})/)![1];
  await expect(page.locator("h1")).toContainText("Supercali");
  await noSidewaysScroll(page, "profile");
  await page.goto("/cats");
  await expect(page.getByText(name).first()).toBeVisible();
  await noSidewaysScroll(page, "Cats");
  // never placed on the map without a dated sighting; present in the list as "Area unknown"
  await page.goto("/");
  await homeReady(page);
  await expect(page.getByTestId(`marker-${name}`)).toHaveCount(0);
  await noSidewaysScroll(page, "Home");
  await page.getByRole("button", { name: "List", exact: true }).click();
  const row = page.getByTestId("home-list").getByTestId(`row-${name}`);
  await expect(row).toContainText("Area unknown");
  await row.click();
  const sheet = page.getByTestId("cat-sheet");
  await expect(sheet.getByRole("heading", { level: 2 })).toContainText("Supercali");
  await expect(sheet.getByRole("button", { name: /^Close/ })).toBeInViewport(); // the name does not push the controls off screen
  await noSidewaysScroll(page, "Home sheet");
  await page.screenshot({ path: "docs/evidence/release/home/home-320-long-name.png" });
  await page.goto(`/cats/${id}/log`);
  await noSidewaysScroll(page, "log form");
  // the new screens that show a cat's name: finding it by hand on Scan and the separate sighting question, then
  // (her first sighting of it) the reveal, the card, the album and the map's tray
  await page.goto("/scan");
  await page.getByTestId("identify-search").fill("Supercali");
  await expect(page.getByTestId(`manual-${name}`)).toBeVisible();
  await noSidewaysScroll(page, "Scan, searching by hand");
  await page.getByTestId(`manual-${name}`).click();
  await expect(page.getByTestId("scan-sighting").getByTestId("chosen-name")).toContainText("Supercali");
  await expect(page.getByTestId("confirm-sighting")).toBeInViewport();
  await noSidewaysScroll(page, "Scan, the sighting step");
  await page.getByTestId("confirm-sighting").click();
  await page.waitForURL(new RegExp(`/collection/${id}\\?from=stamp`));
  await expect(page.getByTestId("reveal-line")).toContainText("Supercali");
  await noSidewaysScroll(page, "the reveal");
  await page.goto(`/collection/${id}`);
  await expect(page.getByTestId("fieldbook-card").first()).toHaveAttribute("data-stage", "met");
  await noSidewaysScroll(page, "the card");
  await page.goto(`/collection?card=${id}`);
  await expect(page.getByTestId("front-card")).toHaveAccessibleName(new RegExp(`^${name}'s card`));
  await expect(page.getByTestId("view-card").or(page.getByTestId("help-cat")).first()).toBeInViewport();
  await noSidewaysScroll(page, "the album");
  await page.screenshot({ path: "docs/evidence/release/home/collection-320-long-name.png" });
  await page.goto("/");
  await homeReady(page);
  await expect(page.getByTestId(`tray-${name}`)).toBeVisible();
  await noSidewaysScroll(page, "Home with the card in the tray");
  await aisha.context.close();
});

// The same final screens in each browser engine, at the narrowest and widest phone widths. The pictures are for
// people to look at (docs/evidence/release/final); the assertions only guard what a picture cannot: nothing
// scrolls sideways, the markers are placed and the first action is on screen.
test("final screens at 320 and 430 in this browser engine @webkit", async ({ browser }, info) => {
  test.setTimeout(420_000);
  const engine = info.project.name;
  const { mkdirSync } = await import("node:fs");
  mkdirSync("docs/evidence/release/final", { recursive: true });
  for (const [width, height] of [[320, 568], [430, 932]] as const) {
    const s = await session(browser, "Aisha", { viewport: { width, height }, reducedMotion: "reduce" });
    const page = s.page;
    const shot = (name: string) => page.screenshot({ path: `docs/evidence/release/final/${engine}-${width}-${name}.png` });
    await page.goto("/");
    await homeReady(page);
    await expect(page.getByTestId("marker-Kopi")).toBeVisible();
    await noSidewaysScroll(page, `Home ${width}`);
    await shot("home");
    await expect(mainNav(page).getByRole("link")).toHaveCount(5);
    await page.getByTestId("marker-Kopi").click();
    const sheet = page.getByTestId("cat-sheet");
    await expect(sheet.getByRole("button", { name: "Feed", exact: true })).toBeInViewport();
    // the chosen portrait stays above the sheet, whole, and nothing (caption, filter, zoom buttons) lies on top of it
    const marker = page.getByTestId("marker-Kopi");
    await expect(marker).toBeInViewport({ ratio: 0.99 });
    await expect.poll(() => marker.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + 28); // the middle of the photo
      return !!top && el.contains(top);
    })).toBe(true);
    await expect(page.getByTestId("map-caption")).toBeVisible();
    await expect(page.getByTestId("map-attribution")).toBeVisible();
    // the shortcut row stays where there is room for it; on the shortest phones it steps aside with the header
    if (height > 660) await expect(page.getByTestId("needs-help-count")).toBeVisible();
    else await expect(page.getByTestId("needs-help-filter")).toBeHidden();
    await shot("home-selected");
    // on the shortest phones the page header steps aside while a sheet is open; closing the sheet brings it back
    await sheet.getByRole("button", { name: /^Close/ }).click();
    await expect(page.getByTestId("needs-help-count")).toBeVisible(); // back as soon as the sheet is closed
    await page.getByRole("button", { name: "List", exact: true }).click();
    await expect(page.getByTestId("home-list")).toBeVisible();
    await shot("home-list");
    for (const [url, name] of [["/collection", "collection"], ["/scan", "scan"], ["/community", "community"], ["/me", "me"], ["/cats", "cats"], ["/photos", "photos"], ["/tasks", "requests"], ["/report", "report"]] as const) {
      await page.goto(url);
      await expect(page.locator("h1").first()).toBeVisible();
      await noSidewaysScroll(page, `${name} ${width}`);
      await shot(name);
    }
    await s.context.close();
  }
  // the entry screen, signed out
  const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
  const entry = waitForApp(await context.newPage());
  await entry.goto("/sign-in");
  await expect(entry.getByRole("heading", { name: "Welcome!" })).toBeVisible();
  await expect(entry.getByTestId("play-as-guest")).toHaveText("Play as guest");
  await expect(entry.getByTestId("play-as-guest")).toBeInViewport();
  await expect(entry.getByRole("link", { name: "Log in as caretaker" })).toBeInViewport();
  await noSidewaysScroll(entry, "entry 320");
  await entry.screenshot({ path: `docs/evidence/release/final/${engine}-320-entry.png` });
  // the guest's game screens at 320 in this engine: invitation, scripted encounter, the reveal and the album
  await entry.getByTestId("play-as-guest").click();
  await entry.waitForURL((u) => u.pathname === "/");
  await homeReady(entry);
  await expect(entry.getByTestId("meet-invite")).toBeInViewport();
  await entry.screenshot({ path: `docs/evidence/release/final/${engine}-320-guest-home.png` });
  await entry.getByTestId("meet-invite").click();
  await expect(entry.getByTestId("identify-result")).toHaveAttribute("data-status", "scripted");
  await noSidewaysScroll(entry, "scripted encounter 320");
  await entry.getByTestId("identify-yes").click();
  await entry.getByTestId("confirm-sighting").click();
  await expect(entry.getByTestId("reveal")).toHaveAttribute("data-stage", "met");
  await noSidewaysScroll(entry, "reveal 320");
  await entry.screenshot({ path: `docs/evidence/release/final/${engine}-320-guest-reveal.png` });
  await entry.goto("/collection");
  await expect(entry.getByTestId("fieldbook-album").getByTestId("fieldbook-card")).toHaveCount(1);
  await noSidewaysScroll(entry, "guest album 320");
  await entry.screenshot({ path: `docs/evidence/release/final/${engine}-320-guest-collection.png` });
  await context.close();
});
