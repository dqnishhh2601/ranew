// Things that go wrong outdoors, and the release rules about them: the connection drops while saving, the text is
// set to twice its size, and a cat has a very long name. Runs last because it adds a cat to the shared demo data.
import { expect, homeReady, openCat, session, test } from "./helpers";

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
  await page.getByTestId("strip-Pepper").click();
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
  for (const name of ["Map", "Cats", "Identify", "Photos", "Me"]) {
    await expect(page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name }), `${name} in the navigation`).toBeInViewport({ ratio: 0.99 });
  }
  // the title wraps rather than sliding under the Map / List switch
  const overlap = await page.evaluate(() => {
    const h = document.querySelector("h1")!.getBoundingClientRect(), g = document.querySelector('[aria-label="Show cats as"]')!.getBoundingClientRect();
    return Math.max(0, Math.min(h.right, g.right) - Math.max(h.left, g.left)) > 1 && Math.max(0, Math.min(h.bottom, g.bottom) - Math.max(h.top, g.top)) > 1;
  });
  expect(overlap, "the title and the Map / List switch overlap").toBe(false);
  await page.getByTestId("strip-Mochi").click();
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
  for (const [url, what] of [["/cats", "Cats"], ["/identify", "Identify"], ["/report", "Report"], ["/me", "Me"], ["/me/fieldbook", "Fieldbook"]] as const) {
    await page.goto(url);
    await expect(page.locator("h1").first()).toBeVisible();
    await noSidewaysScroll(page, what);
  }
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
  // never placed on the map without a dated sighting; present in the strip and the list as "Area unknown"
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
    await page.getByTestId("strip-Kopi").click();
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
    await expect(page.getByTestId("needs-help-count")).toBeVisible();
    await shot("home-selected");
    // on the shortest phones the page header steps aside while a sheet is open; closing the sheet brings it back
    await sheet.getByRole("button", { name: /^Close/ }).click();
    await page.getByRole("button", { name: "List", exact: true }).click();
    await expect(page.getByTestId("home-list")).toBeVisible();
    await shot("home-list");
    for (const [url, name] of [["/cats", "cats"], ["/identify", "identify"], ["/photos", "photos"], ["/me", "me"], ["/me/fieldbook", "fieldbook"], ["/tasks", "requests"], ["/report", "report"]] as const) {
      await page.goto(url);
      await expect(page.locator("h1").first()).toBeVisible();
      await noSidewaysScroll(page, `${name} ${width}`);
      await shot(name);
    }
    await s.context.close();
  }
  // the entry screen, signed out
  const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
  const entry = await context.newPage();
  await entry.goto("/sign-in");
  await expect(entry.getByRole("heading", { name: "Welcome!" })).toBeVisible();
  await expect(entry.getByRole("button", { name: "Continue as guest" })).toBeInViewport();
  await entry.screenshot({ path: `docs/evidence/release/final/${engine}-320-entry.png` });
  await context.close();
});
