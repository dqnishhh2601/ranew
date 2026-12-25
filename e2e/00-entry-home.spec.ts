// Release checks for the entry screen, guest demo and the map-first Home ("Map & Collect"), in a real browser
// against a production build. Runs first, on the freshly seeded picture. Everything a guest does here stays in that
// guest's sandbox, so the shared demo data is exactly as seeded when the later files start.
import { mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { GAME_ON, NAV, enterAsGuest, expect, guestSession, homeReady, locationApiCalls, mainNav, openCat, selectCat, session, signIn, smallTargets, test, waitForApp, watchLocationApi, writeEvidence } from "./helpers";

const shots = "docs/evidence/release/home";
mkdirSync(shots, { recursive: true });
const taps: Record<string, number> = {};
const measures: Record<string, unknown> = {};
test.afterAll(() => {
  writeEvidence(`${shots}/measurements.json`, JSON.stringify({ taps, ...measures }, null, 2) + "\n");
});

/** Every control on Home, and every control on Home plus every link in the primary navigation landmark. */
const HOME_ONLY = '[data-testid="home"] button, [data-testid="home"] a';
const HOME_CONTROLS = `${HOME_ONLY}, nav[aria-label="Main"] a`;

/**
 * How much of the map can actually be seen. The map runs under a floating header and a floating bottom panel, so its
 * own height says little: this takes every box that lies over it (title, mode label, Map / List, the shortcut row,
 * the bottom panel, the caption, the zoom buttons, the licence link, any notice) and measures their union against
 * the map, by sampling a 2px grid. Streets, labels and cat pins are the map itself and are not counted. Neither is
 * the soft shade behind the title, which the map shows through; its height is reported separately.
 */
async function mapClear(page: Page) {
  return page.evaluate(() => {
    const home = document.querySelector('[data-testid="home"]')!;
    const map = document.querySelector('[data-testid="yishun-map"]')!.getBoundingClientRect();
    const shown = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
    const q = (s: string) => Array.from(home.querySelectorAll(s)).filter(shown);
    const bottom = home.querySelector('[data-testid="sheet"]')!.parentElement!;
    const boxes = [
      ...q("header h1"), ...q('header [data-testid="home-mode"]'), ...q('header [role="group"]'),
      ...Array.from(bottom.querySelectorAll(':scope > div > *')).filter(shown), ...q('[data-testid="sheet"]'),
      ...q('[data-testid="map-caption"]'), ...q('[data-testid="map-attribution"]'),
      ...q('[data-testid="yishun-map"] > div:has(> button[aria-label="Zoom in"])'), ...q('[data-testid="yishun-map"] > [role="status"]'),
    ].map((el) => el.getBoundingClientRect());
    const hit = (x: number, y: number) => boxes.some((r) => x >= r.left && x < r.right && y >= r.top && y < r.bottom);
    const step = 2;
    let cells = 0, covered = 0;
    for (let y = map.top + step / 2; y < map.bottom; y += step) for (let x = map.left + step / 2; x < map.right; x += step) { cells++; if (hit(x, y)) covered++; }
    // along the middle of the screen: how much of the full width is open map
    let open = 0;
    const midY = window.innerHeight / 2;
    for (let x = 0.5; x < window.innerWidth; x++) if (x >= map.left && x < map.right && midY >= map.top && midY < map.bottom && !hit(x, midY)) open++;
    const shade = home.querySelector(':scope > div[aria-hidden="true"]')?.getBoundingClientRect().height ?? 0;
    const round = (n: number) => Math.round(n * 1000) / 1000;
    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      map: { w: Math.round(map.width), h: Math.round(map.height) },
      overlays: boxes.length,
      /** open map as a share of the whole viewport (the navigation bar counts against it) */
      clearOfViewport: round(((cells - covered) * step * step) / (window.innerWidth * window.innerHeight)),
      clearOfMap: round((cells - covered) / cells),
      mapWidthOfViewport: round(map.width / window.innerWidth),
      clearWidthAtMiddle: round(open / window.innerWidth),
      translucentShadeHeight: Math.round(shade),
      scroll: { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight },
    };
  });
}

test("entry screen: Welcome!, one photo, two ways in, and nothing that hands out privileges", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome!");
  await expect(page.getByText("Meet the cats of Yishun.")).toBeVisible();
  // the wordmark sits above the headline
  const mark = await page.getByText("Ranew", { exact: true }).first().boundingBox();
  const h1 = await page.getByRole("heading", { level: 1 }).boundingBox();
  expect(mark!.y).toBeLessThan(h1!.y);
  const imgs = page.locator("main img");
  await expect(imgs).toHaveCount(1);
  await expect.poll(() => imgs.first().evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  await expect(imgs.first()).toHaveAttribute("alt", /ginger cat/i);
  await expect(page.getByRole("link", { name: "Log in as caretaker" })).toBeVisible();
  // a first-time visitor is offered "Play as guest" (a returning guest reads "Continue as guest": 10-guest-game), and
  // is told before tapping that the demo is fictional and how long it is kept
  const guest = page.getByTestId("play-as-guest");
  await expect(guest).toHaveText("Play as guest");
  await expect(page.getByRole("button", { name: "Play as guest", exact: true })).toBeVisible();
  await expect(page.getByTestId("guest-fiction-note")).toContainText(/fictional demo/i);
  await expect(page.getByTestId("guest-fiction-note")).toContainText(/seven days/i);
  expect(await smallTargets(page, "main button, main a")).toEqual([]);
  const body = await page.locator("body").innerText();
  expect(body).not.toMatch(/Try the demo|moderator|Mei|Aisha|Willow|Continue as/i);
  await page.screenshot({ path: `${shots}/entry-390.png` });

  await page.getByRole("link", { name: "Log in as caretaker" }).click();
  await expect(page.locator("#email")).toBeVisible();
  await expect(page.getByRole("button", { name: "Log in", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome!");
});

test("guest entry is one tap and lands on the Yishun map", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Play as guest", exact: true }).click(); // the one tap
  taps["guest entry"] = 1;
  await expect(page).toHaveURL(/\/$/);
  await homeReady(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Yishun");
  await expect(page.getByTestId("home-mode")).toHaveText("Guest · fictional demo");
  // exactly five destinations, in this order
  const nav = mainNav(page);
  await expect(nav).toHaveCount(1);
  await expect(nav.getByRole("link")).toHaveText([...NAV]);
  await expect(nav.getByRole("link", { name: "Map" })).toHaveAttribute("aria-current", "page");
  // a new guest's bottom panel is one invitation to a fictional sample encounter, not a list of cats to chase
  if (GAME_ON) {
    await expect(page.getByTestId("meet-invite")).toBeVisible();
    // it is named by the words on it (so voice control can say what is seen), and those words say it is fictional
    await expect(page.getByTestId("meet-invite")).toHaveAccessibleName(/^Fictional sample · no camera Meet \w+ Say hello$/);
    await expect(page.getByTestId("meet-invite")).toContainText(/Meet \w+/);
    await expect(page.getByTestId("meet-invite")).toContainText("Fictional sample · no camera");
    await expect(page.getByTestId("meet-invite")).toHaveAttribute("href", /^\/scan\?meet=[0-9a-f-]{36}$/);
  } else {
    await expect(page.getByTestId("meet-invite")).toHaveCount(0); // FIELDBOOK=0: no game is offered
    await expect(page.getByTestId("needs-help-line")).toBeVisible();
  }
  await expect(page.getByTestId("collection-tray")).toHaveCount(0);
  await nav.getByRole("link", { name: "Scan" }).click(); // Scan is one tap from a primary tab
  await expect(page).toHaveURL(/\/scan$/);
  await expect(mainNav(page).getByRole("link", { name: "Scan" })).toHaveAttribute("aria-current", "page");
  taps["scan from a primary tab"] = 1;
  // and each of the other destinations opens and lights up its own tab
  for (const [name, path] of [["Collection", "/collection"], ["Community", "/community"], ["Profile", "/me"], ["Map", "/"]] as const) {
    await mainNav(page).getByRole("link", { name }).click();
    await expect(page).toHaveURL(new RegExp(`${path === "/" ? "/" : path}$`));
    await expect(mainNav(page).getByRole("link", { name })).toHaveAttribute("aria-current", "page");
    await expect(mainNav(page).locator('[aria-current="page"]')).toHaveCount(1);
  }
});

test("Home at phone size: the map dominates, nothing scrolls, and the seeded picture is right", async ({ browser }) => {
  // the reference phone of the design brief
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  const page = waitForApp(await context.newPage());
  await watchLocationApi(page); // count any use of the browser's location API from the first script onwards
  await enterAsGuest(page);
  await homeReady(page);
  const vp = page.viewportSize()!;
  const m = await mapClear(page);
  expect(m.scroll.sh).toBeLessThanOrEqual(vp.height + 1); // one screen, no page scroll
  expect(m.scroll.sw).toBeLessThanOrEqual(vp.width);
  expect(m.overlays).toBeGreaterThanOrEqual(8); // title, mode, switch, two shortcuts, panel, caption, licence, zoom
  expect(m.map.h).toBeGreaterThan(vp.height * 0.5);
  // The brief: at least 60% of the phone screen is open map, with the title, mode label, Map / List switch, shortcut
  // row, bottom panel, caption, zoom buttons and licence link all counted against it. Soft, so that the rest of
  // this test still reports when the figure is short; the figure itself is written to measurements.json.
  measures["collapsed (guest, 390×844)"] = m;
  expect.soft(m.clearOfViewport, `open map is ${(m.clearOfViewport * 100).toFixed(1)}% of the 390×844 screen for a new guest (it is ${(m.clearOfMap * 100).toFixed(1)}% of the map's own box)`).toBeGreaterThanOrEqual(0.6);

  await expect(page.getByTestId("map-caption")).toHaveText("Last seen · Approximate areas");
  await expect(page.getByTestId("map-attribution")).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
  // care shortcuts: one filter with its count, and Report
  await expect(page.getByTestId("needs-help-filter")).toContainText("Needs help");
  await expect(page.getByTestId("needs-help-count")).toHaveText("3");
  await expect(page.getByTestId("home-report")).toHaveText("Report");
  // one bottom panel, and for a new guest it is the invitation
  await expect(page.getByTestId("sheet")).toHaveCount(1);
  await expect(page.getByTestId("sheet").getByTestId(GAME_ON ? "meet-invite" : "needs-help-line")).toBeVisible();
  // the old portrait strip is gone: cats are reached from the map or the list
  await expect(page.getByTestId("photo-strip")).toHaveCount(0);
  // four single markers and one cluster, every one inside the map
  const map = page.getByTestId("yishun-map");
  for (const name of ["Ginger", "Kopi", "Oreo", "Pepper"]) await expect(map.getByTestId(`marker-${name}`)).toBeVisible();
  await expect(map.getByTestId("marker-Kopi")).toHaveAttribute("data-needs-help", "1");
  await expect(map.getByTestId("marker-Oreo")).toHaveAccessibleName(/Oreo, Khatib\. Last seen 4 days ago .*Needs a check: Last seen 4 days ago/);
  await expect(map.getByTestId("marker-Ginger")).toHaveAttribute("data-needs-help", "0");
  // nothing is marked as collected for someone who has collected nothing
  for (const name of ["Ginger", "Kopi", "Oreo", "Pepper"]) await expect(map.getByTestId(`marker-${name}`)).toHaveAttribute("data-met", "0");
  const cluster = map.getByTestId("cluster-Yishun Park");
  await expect(cluster).toHaveAttribute("data-count", "2");
  await expect(cluster).toHaveAttribute("data-attention", "1");
  await expect(cluster).toHaveAccessibleName("2 cats last seen around Yishun Park, 1 needs a check. Show them");
  const mapBox = (await map.boundingBox())!;
  const panelTop = (await page.getByTestId("sheet").boundingBox())!.y;
  for (const b of await map.locator("ul button").all()) {
    const r = (await b.boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(mapBox.x - 1);
    expect(r.x + r.width).toBeLessThanOrEqual(mapBox.x + mapBox.width + 1);
    expect(r.y).toBeGreaterThanOrEqual(mapBox.y - 1);
    expect(r.y + r.height).toBeLessThanOrEqual(mapBox.y + mapBox.height + 1);
    // the opening view keeps every pin clear of the floating panel, so each can be tapped
    expect(r.y + r.height, "a pin is under the bottom panel").toBeLessThanOrEqual(panelTop + 1);
    await b.click({ trial: true });
  }
  // no location permission is ever requested, and there is no "you are here"
  expect(await locationApiCalls(page)).toBe(0);
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/language model|more than one reason|Willow|you are here|your location/i);
  await page.screenshot({ path: `${shots}/a-collapsed-390.png` });
  await context.close();
});

test("Home on a desktop (1440×900): the map keeps at least 70% of the width beside the rail and the panel", async ({ browser }) => {
  const g = await guestSession(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = g.page;
  await homeReady(page);
  const m = await mapClear(page);
  expect(m.scroll.sw).toBeLessThanOrEqual(1440);
  expect(m.scroll.sh).toBeLessThanOrEqual(901);
  expect(m.mapWidthOfViewport, "the map's own width").toBeGreaterThanOrEqual(0.7);
  expect(m.clearWidthAtMiddle, "open map across the middle of the screen").toBeGreaterThanOrEqual(0.7);
  measures["collapsed (guest, 1440×900)"] = m;
  // the rail carries the same five destinations
  await expect(mainNav(page)).toHaveCount(1);
  await expect(mainNav(page).getByRole("link").filter({ hasText: /^(Map|Collection|Scan|Community|Profile)$/ })).toHaveText([...NAV]);
  expect(await smallTargets(page, HOME_ONLY, 44)).toEqual([]); // 48px is checked control by control in the test below
  for (const name of ["Ginger", "Kopi", "Oreo", "Pepper"]) await expect(page.getByTestId(`marker-${name}`)).toBeInViewport({ ratio: 1 });
  // with a cat chosen the panel grows, and the map still has most of the screen
  await page.getByTestId("marker-Oreo").click();
  await expect(page.getByTestId("cat-sheet")).toBeVisible();
  const selected = await mapClear(page);
  expect(selected.mapWidthOfViewport).toBeGreaterThanOrEqual(0.7);
  expect(selected.clearOfViewport, "open map with a cat chosen").toBeGreaterThanOrEqual(0.6);
  measures["selected (guest, 1440×900)"] = selected;
  await expect(page.getByTestId("marker-Oreo")).toBeInViewport({ ratio: 1 });
  expect(await smallTargets(page, HOME_ONLY, 44)).toEqual([]);
  await page.screenshot({ path: `${shots}/home-1440.png` });
  await g.context.close();
});

test("the primary navigation and every Home control is at least 48px, for a guest and for a caretaker with a card", async ({ browser }) => {
  test.setTimeout(240_000);
  // Every state of Home is measured, and every control that is short is named with its size. The checks are soft so
  // that one run lists all of them (the test still fails if there is any).
  const found: Record<string, string[]> = {};
  const measure = async (page: Page, state: string, scope = HOME_CONTROLS) => {
    const small = await smallTargets(page, scope);
    if (small.length) found[state] = small;
    expect.soft(small, `${state}: controls under 48px`).toEqual([]);
  };
  for (const who of ["guest", "Aisha"] as const) {
    const s = who === "guest"
      ? await guestSession(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true })
      : await session(browser, who, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
    const page = s.page;
    await homeReady(page);
    // the five tabs themselves, by measurement
    const tabs = await mainNav(page).getByRole("link").evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { name: (el.textContent ?? "").trim(), w: r.width, h: r.height }; }));
    expect(tabs.map((t) => t.name)).toEqual([...NAV]);
    for (const t of tabs) {
      expect(t.w, `${who}: ${t.name} tab width`).toBeGreaterThanOrEqual(48);
      expect(t.h, `${who}: ${t.name} tab height`).toBeGreaterThanOrEqual(48);
    }
    // Aisha's seeded card (help with Kaya, confirmed by a neighbour) is in the tray; a guest has the invitation
    if (who === "guest") {
      if (GAME_ON) await expect(page.getByTestId("meet-invite")).toBeVisible();
    } else if (GAME_ON) {
      await expect(page.getByTestId("collection-tray")).toBeVisible();
      await expect(page.getByTestId("continue-collection")).toBeVisible();
      await expect(page.getByTestId("tray-Kaya").getByTestId("fieldbook-card")).toHaveAttribute("data-stage", "helping");
      await expect(page.getByTestId("meet-invite")).toHaveCount(0); // a member is never walked to a cat
    }
    await measure(page, `${who}, phone: collapsed`);
    await page.getByTestId("cluster-Yishun Park").click();
    await expect(page.getByTestId("zone-sheet")).toBeVisible();
    await measure(page, `${who}, phone: area list`);
    await page.getByTestId("zone-sheet").getByTestId("row-Kaya").click();
    await expect(page.getByTestId("cat-sheet")).toBeVisible();
    await measure(page, `${who}, phone: cat chosen`);
    await page.getByTestId("cat-sheet").getByRole("button", { name: "More" }).click();
    await measure(page, `${who}, phone: More open`);
    await page.getByTestId("cat-sheet").getByRole("button", { name: "Sighting", exact: true }).click();
    await expect(page.getByRole("button", { name: "Save sighting" })).toBeVisible();
    await measure(page, `${who}, phone: sighting form`, `${HOME_CONTROLS}, [data-testid="home"] select`);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("button", { name: /^Close/ }).click();
    await page.getByRole("button", { name: "List", exact: true }).click();
    await expect(page.getByTestId("home-list")).toBeVisible();
    await measure(page, `${who}, phone: list`);
    // the same on a wide screen, where the navigation is a rail
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await homeReady(page);
    await expect(mainNav(page)).toHaveCount(1);
    const rail = await mainNav(page).getByRole("link").evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { name: (el.textContent ?? "").trim() || el.getAttribute("aria-label") || "", w: Math.round(r.width), h: Math.round(r.height) }; }));
    measures[`rail links (${who}, 1440×900)`] = rail;
    for (const name of NAV) {
      const t = rail.find((r) => r.name === name);
      expect(t, `${who}: ${name} in the rail`).toBeTruthy();
      expect(Math.min(t!.w, t!.h), `${who}: ${name} in the rail`).toBeGreaterThanOrEqual(48);
    }
    await measure(page, `${who}, desktop: collapsed`);
    await page.getByTestId("marker-Oreo").click();
    await expect(page.getByTestId("cat-sheet")).toBeVisible();
    await measure(page, `${who}, desktop: cat chosen`);
    await s.context.close();
  }
  measures["controls under 48px"] = found;
});

test("no location is asked for on Home or Scan, by a guest or a caretaker, and the server forbids the API", async ({ browser }) => {
  for (const who of ["guest", "Chitra"] as const) {
    // no permission is granted to this context: a request would surface as a call counted below
    const context = await browser.newContext({ permissions: [] });
    await watchLocationApi(context);
    const page = waitForApp(await context.newPage());
    if (who === "guest") await enterAsGuest(page); else await signIn(page, who);
    await page.goto("/");
    await homeReady(page);
    await page.getByTestId("marker-Oreo").click();
    await page.getByTestId("cat-sheet").getByRole("button", { name: "Sighting", exact: true }).click();
    await expect(page.getByText("A broad area only. Ranew never asks for the exact spot.").or(page.getByText(/Filled in from the last sighting/))).toBeVisible();
    await page.getByRole("button", { name: "Show all cats on the map" }).click(); // the "locate" shaped button fits the cats; it is not "find me"
    expect(await locationApiCalls(page), `${who}: Home`).toBe(0);
    const scan = await page.goto("/scan");
    expect(scan!.headers()["permissions-policy"]).toContain("geolocation=()");
    await expect(page.getByTestId("scan-pick")).toBeVisible();
    await page.getByTestId("identify-search").fill("o");
    await expect(page.getByTestId("manual-results").getByRole("button").first()).toBeVisible();
    expect(await locationApiCalls(page), `${who}: Scan`).toBe(0);
    await expect(page.locator("main")).not.toContainText(/your location|near you|GPS/i);
    await context.close();
  }
});

test("old addresses still open: Identify lands on Scan, Fieldbook on Collection, a card link on that card", async ({ browser }) => {
  const aisha = await session(browser, "Aisha");
  const g = await guestSession(browser);
  const kaya = await openCat(aisha.page, "Kaya");
  for (const s of [aisha, g]) {
    await s.page.goto("/identify");
    await expect(s.page).toHaveURL(/\/scan$/);
    await expect(s.page.getByRole("heading", { level: 1, name: "Scan" })).toBeVisible();
    await expect(mainNav(s.page).getByRole("link", { name: "Scan" })).toHaveAttribute("aria-current", "page");
    await s.page.goto("/me/fieldbook");
    await expect(s.page).toHaveURL(/\/collection$/);
    await expect(s.page.getByRole("heading", { level: 1, name: "Collection" })).toBeVisible();
    await expect(mainNav(s.page).getByRole("link", { name: "Collection" })).toHaveAttribute("aria-current", "page");
    await s.page.goto(`/me/fieldbook/${kaya}`);
    await expect(s.page).toHaveURL(GAME_ON ? new RegExp(`/collection/${kaya}$`) : /\/collection$/); // with the game off a card address falls back to the Collection page
  }
  // Aisha's bookmark opens her own card; the guest, who has not met Kaya, is told there is no card yet
  if (GAME_ON) {
    await expect(aisha.page.getByTestId("fieldbook-card").first()).toHaveAttribute("data-stage", "helping");
    await expect(g.page.getByTestId("fieldbook-nocard")).toBeVisible();
  } else {
    for (const s of [aisha, g]) await expect(s.page.locator("main")).toContainText("The collection is switched off for Yishun.");
  }
  // the pages that did not move are where they were, under the tab they now belong to
  for (const [path, tab] of [["/cats", "Collection"], ["/tasks", "Community"], ["/photos", "Community"], ["/report", "Map"], ["/add", "Scan"], ["/me/reports", "Profile"]] as const) {
    await aisha.page.goto(path);
    await expect(aisha.page).toHaveURL(new RegExp(`${path}$`));
    await expect(aisha.page.locator("main h1").first()).toBeVisible();
    await expect(mainNav(aisha.page).locator('[aria-current="page"]')).toHaveText(tab);
  }
  await aisha.context.close();
  await g.context.close();
});

test("a marker shows the last feeding in one tap; Back closes the sheet; a reload keeps the selection", async ({ page }) => {
  await enterAsGuest(page);
  await homeReady(page);
  await page.getByTestId("marker-Oreo").click(); // one tap
  taps["marker to last feeding"] = 1;
  const sheet = page.getByTestId("cat-sheet");
  await expect(sheet.getByRole("heading", { level: 2 })).toHaveText("Oreo");
  await expect(sheet.getByTestId("cat-area")).toHaveText("Khatib");
  await expect(sheet.getByTestId("cat-last-seen")).toHaveText("Last seen 4 days ago");
  await expect(sheet.getByTestId("cat-last-fed")).toContainText(/^Last fed (today|yesterday), /); // food was left; that is not a sighting
  await expect(sheet.getByTestId("cat-reason")).toContainText("No confirmed sighting in the last 72 hours");
  for (const name of ["Feed", "Sighting"]) await expect(sheet.getByRole("button", { name, exact: true })).toBeVisible();
  for (const name of ["Report", "Profile"]) await expect(sheet.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "More" })).toBeVisible();
  await expect(page).toHaveURL(/\?cat=[0-9a-f-]{36}/);
  await expect(page.getByTestId("marker-Oreo")).toHaveAttribute("aria-pressed", "true");
  // the one bottom panel is now this cat's sheet: the invitation has stepped aside, not stacked on top
  await expect(page.getByTestId("sheet")).toHaveCount(1);
  await expect(page.getByTestId("sheet").getByTestId("cat-sheet")).toBeVisible();
  await expect(page.getByTestId("meet-invite")).toHaveCount(0);
  await expect(page.getByTestId("marker-Oreo")).toBeInViewport({ ratio: 1 });
  // the chosen pin stays above the sheet, whole
  const pin = (await page.getByTestId("marker-Oreo").boundingBox())!;
  const panel = (await page.getByTestId("sheet").boundingBox())!;
  expect(pin.y + pin.height, "the chosen pin is hidden by its own sheet").toBeLessThanOrEqual(panel.y + 1);
  const m = await page.evaluate(() => ({ map: document.querySelector('[data-testid="yishun-map"]')!.getBoundingClientRect().height, sheet: document.querySelector('[data-testid="sheet"]')!.getBoundingClientRect().height }));
  measures["selected (guest, phone project)"] = { mapHeight: Math.round(m.map), sheetHeight: Math.round(m.sheet) };
  await page.screenshot({ path: `${shots}/a-selected-390.png` });

  // choosing another cat while the sheet is open swaps the sheet, without piling up history entries
  taps["another cat while a sheet is open"] = await selectCat(page, "Ginger");
  await expect(page.getByTestId("marker-Ginger")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("marker-Oreo")).toHaveAttribute("aria-pressed", "false");
  await expect(sheet.getByRole("heading", { level: 2 })).toHaveText("Ginger");

  await page.reload();
  await expect(page.getByTestId("cat-sheet").getByRole("heading", { level: 2 })).toHaveText("Ginger");
  await selectCat(page, "Kaya"); // through the Yishun Park cluster and its list
  await page.goBack(); // browser Back closes the sheet rather than leaving the app
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("cat-sheet")).toHaveCount(0);
  await expect(page.getByTestId(GAME_ON ? "meet-invite" : "needs-help-line")).toBeVisible(); // the panel is the tray again
  await expect(page.getByTestId("needs-help-count")).toBeVisible();
});

test("a cluster opens a photo list; the Needs help filter and List agree with the map", async ({ page }) => {
  await enterAsGuest(page);
  await homeReady(page);
  await page.getByTestId("cluster-Yishun Park").click();
  const zone = page.getByTestId("zone-sheet");
  await expect(zone.getByRole("heading", { level: 2 })).toHaveText("Yishun Park · 2 cats");
  await expect(zone.getByRole("button")).toHaveCount(3); // Close, Kaya, Mochi
  await zone.getByTestId("row-Mochi").click();
  taps["a cat that shares its area: cluster, then the cat"] = 2;
  await expect(page.getByTestId("cat-sheet").getByRole("heading", { level: 2 })).toHaveText("Mochi");
  await expect(page.getByTestId("cat-sheet").getByTestId("cat-reason")).toContainText("No feed logged today");
  await page.getByRole("button", { name: "Close Mochi" }).click();
  await expect(page.getByTestId("cat-sheet")).toHaveCount(0);

  const filter = page.getByTestId("needs-help-filter");
  await filter.click();
  await expect(filter).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/filter=help/);
  // the map now holds exactly the three cats that need a check, each on its own pin
  await expect(page.getByTestId("yishun-map").locator("ul button")).toHaveCount(3);
  await expect(page.getByTestId("marker-Ginger")).toHaveCount(0);
  await expect(page.getByTestId("marker-Pepper")).toHaveCount(0);
  await expect(page.getByTestId("marker-Kopi")).toBeVisible();
  await expect(page.getByTestId("marker-Oreo")).toBeVisible();
  await expect(page.getByTestId("marker-Mochi")).toBeVisible(); // alone in its zone once Kaya is filtered out
  await expect(page.getByTestId("needs-help-count")).toHaveText("3");

  await page.getByRole("button", { name: "List", exact: true }).click();
  const list = page.getByTestId("home-list");
  await expect(list.getByRole("heading", { level: 2 }).first()).toHaveText("Cats that need a check");
  await expect(list.locator("ul").first().getByRole("button")).toHaveCount(3);
  for (const name of ["Kopi", "Oreo", "Mochi"]) await expect(list.getByTestId(`row-${name}`)).toBeVisible();
  // the filter is a map shortcut; it is switched off from the map, and List follows
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.getByTestId("needs-help-filter").click();
  await expect(page.getByTestId("needs-help-filter")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("yishun-map").locator("ul button")).toHaveCount(5); // four pins and the cluster again
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(list.getByRole("heading", { level: 2 }).first()).toHaveText("All cats");
  await expect(list.locator("ul").first().getByRole("button")).toHaveCount(6);
  // area, then the one reason, said once (the reason already is "Last seen 4 days ago", so it is not repeated)
  const oreoRow = (await list.getByTestId("row-Oreo").innerText()).replace(/\s+/g, " ");
  expect(oreoRow).toContain("Khatib");
  expect(oreoRow.match(/Last seen 4 days ago/g)?.length).toBe(1);
  await expect(list.getByText("Recent activity")).toBeVisible();
  await page.screenshot({ path: `${shots}/list-390.png` });
  // List is a complete alternative to the map: selecting works from here too
  await list.getByTestId("row-Pepper").click();
  await expect(page.getByTestId("cat-sheet").getByRole("heading", { level: 2 })).toHaveText("Pepper");
  await expect(page.getByTestId("cat-sheet").getByRole("button", { name: "Feed", exact: true })).toBeInViewport({ ratio: 1 });
});

test("guest: a sighting is saved in two taps, stays private to that guest, and survives a reload", async ({ browser }) => {
  const g = await guestSession(browser);
  await homeReady(g.page);
  await g.page.getByTestId("marker-Oreo").click();
  await g.page.getByTestId("cat-sheet").getByRole("button", { name: "Sighting", exact: true }).click(); // tap 1
  // the area is filled in from the last record, shown, and can be changed before saving
  await expect(g.page.locator("#sighting-area")).toHaveValue(/[0-9a-f-]{36}/);
  await expect(g.page.locator("#sighting-area option:checked")).toHaveText("Khatib");
  await expect(g.page.getByText("Filled in from the last sighting")).toBeVisible();
  await expect(g.page.getByText(/Practice only/)).toBeVisible();
  await g.page.getByRole("button", { name: "Save sighting" }).click(); // tap 2
  taps["selected cat to saved sighting"] = 2;
  await expect(g.page.getByTestId("saved-bar")).toContainText("Practice log saved: Oreo seen, just now. Only you can see it.");
  await expect(g.page.getByTestId("needs-help-count")).toHaveText("2");
  await expect(g.page.getByTestId("cat-last-seen")).toContainText("Last seen today");
  // this guest's own saved sighting is what starts a card: said quietly, never in a dialog
  const toast = g.page.getByTestId("stamp-toast");
  if (GAME_ON) {
    await expect(toast).toHaveAttribute("role", "status");
    await expect(toast).toContainText("You met Oreo!");
  } else await expect(toast).toHaveCount(0);
  await expect(g.page.getByRole("dialog")).toHaveCount(0);
  await g.page.reload();
  await expect(g.page.getByTestId("cat-last-seen")).toContainText("Last seen today");
  await expect(g.page.getByTestId("needs-help-count")).toHaveText("2");
  await expect(g.page.getByTestId("marker-Oreo")).toHaveAttribute("data-met", GAME_ON ? "1" : "0");
  if (GAME_ON) await expect(g.page.getByTestId("marker-Oreo")).toHaveAccessibleName(/In your collection/);
  else await expect(g.page.getByTestId("marker-Oreo")).not.toHaveAccessibleName(/In your collection/);

  // nobody else sees it: not another guest, not a caretaker
  const other = await guestSession(browser);
  await expect(other.page.getByTestId("needs-help-count")).toHaveText("3");
  await expect(other.page.getByTestId("marker-Oreo")).toHaveAttribute("data-met", "0");
  await expect(other.page.getByTestId("collection-tray")).toHaveCount(0); // and no card of the first guest's either
  if (GAME_ON) await expect(other.page.getByTestId("meet-invite")).toBeVisible();
  const aisha = await session(browser, "Aisha");
  await expect(aisha.page.getByTestId("needs-help-count")).toHaveText("3");
  await aisha.page.getByTestId("marker-Oreo").click();
  await expect(aisha.page.getByTestId("cat-last-seen")).toHaveText("Last seen 4 days ago");
  await expect(aisha.page.getByTestId("marker-Oreo")).toHaveAttribute("data-met", "0");
  await aisha.context.close();
  await other.context.close();

  // Undo removes it again
  await selectCat(g.page, "Oreo");
  await g.page.getByTestId("cat-sheet").getByRole("button", { name: "Feed", exact: true }).click();
  await expect(g.page.getByText(/Food left without seeing the cat doesn.t change/)).toBeVisible();
  await g.page.getByRole("button", { name: "Confirm fed" }).click();
  taps["selected cat to saved feed"] = 2;
  await expect(g.page.getByTestId("saved-bar")).toContainText("Practice log saved: Oreo fed");
  await expect(g.page.getByTestId("stamp-toast")).toHaveCount(0); // feeding never earns anything
  await g.page.getByTestId("saved-bar").getByRole("button", { name: "Undo" }).click();
  await expect(g.page.getByTestId("saved-bar")).toContainText("Removed");
  await g.context.close();
});

test("guest: no uploads to shared storage, edits or moderation, by page and by direct request; a report is words only", async ({ browser }) => {
  const g = await guestSession(browser);
  for (const [url, what] of [["/photos/new", "Adding photos"], ["/cats/new", "Adding or editing a cat"], ["/log", "The full care log"]] as const) {
    await g.page.goto(url);
    await expect(g.page).toHaveURL(/\/guest\?for=/);
    await expect(g.page.getByRole("heading", { level: 1 })).toHaveText(`${what} needs a caretaker login`);
  }
  await g.page.goto("/moderation");
  await expect(g.page).toHaveURL(/\/me\?denied=moderation/);
  await g.page.goto("/tasks/review");
  await expect(g.page).toHaveURL(/\/me\?denied=moderation/);
  await g.page.goto("/demo-accounts"); // exists on the test server; a guest gains nothing from it without choosing to switch
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const origin = new URL(g.page.url()).origin;
  const upload = { photo: { name: "x.png", mimeType: "image/png", buffer: png }, file: { name: "x.png", mimeType: "image/png", buffer: png } };
  for (const path of ["/api/photos", "/api/evidence"]) {
    const res = await g.page.request.post(path, { headers: { origin }, multipart: upload });
    expect([401, 403], `${path} → ${res.status()}`).toContain(res.status());
  }
  // Scan is the one place a guest may send a photo. It is compared with the fictional demo gallery only and never
  // kept: whatever the answer, it carries no stored photo and no way to save one. (A real photo: 10-guest-game.)
  const scan = await g.page.request.post("/api/identify", { headers: { origin }, multipart: upload });
  if (scan.ok()) {
    const body = await scan.json();
    expect(body.photoId).toBeNull();
    expect(body.canSave).toBe(false);
    expect(body.scope).toBe("demo");
  } else {
    expect([400, 403, 422, 429, 503], `/api/identify → ${scan.status()}`).toContain(scan.status());
  }
  // from Home, Report opens the form for a guest too, from the shortcut row and from a cat's sheet. It says who will
  // read the report, and it has no photo, no exact place and no wording help (the whole loop: 12-guest-reports).
  await g.page.goto("/");
  await homeReady(g.page);
  await g.page.getByTestId("home-report").click();
  await expect(g.page).toHaveURL(/\/report$/);
  await expect(g.page.getByTestId("report-guest-who")).toContainText("verified caretakers and moderators");
  await expect(g.page.getByTestId("report-guest-limits")).toBeVisible();
  await expect(g.page.getByTestId("evidence-file")).toHaveCount(0);
  await expect(g.page.locator("#report-precise")).toHaveCount(0);
  await expect(g.page.getByTestId("report-helper")).toHaveCount(0);
  await g.page.getByRole("link", { name: "Cancel" }).click();
  await expect(g.page).toHaveURL(/\/$/);
  await homeReady(g.page);
  await g.page.getByTestId("marker-Kopi").click();
  await g.page.getByTestId("cat-sheet").getByRole("link", { name: "Report", exact: true }).click();
  await expect(g.page).toHaveURL(/\/report\?cat=/);
  await expect(g.page.locator("#report-cat")).toHaveValue(/[0-9a-f-]{36}/);
  // a guest has no way into the caretakers' list or the moderators' queue
  await g.page.goto("/reports");
  await expect(g.page).toHaveURL(/\/me\/reports$/);
  await g.context.close();
});

test("the page a caretaker or guest receives holds zone names, never coordinates", async ({ browser }) => {
  const aisha = await session(browser, "Aisha"); // verified caretaker: still no coordinates
  const g = await guestSession(browser);
  for (const s of [aisha, g]) {
    const html = await (await s.page.request.get("/")).text();
    expect(html).toContain("Yishun Park");
    expect(html).not.toMatch(/103\.8\d|\b1\.4[0-4]\d\d\b|"(lat|lon|lng|latitude|longitude)"/);
    const rsc = await (await s.page.request.get("/", { headers: { rsc: "1" } })).text();
    expect(rsc).not.toMatch(/103\.8\d|"(lat|lon|lng|latitude|longitude)"/);
    // the new screens receive cats too (Scan's pick list, the album, recent care): the same rule holds for their data
    for (const path of ["/scan", "/collection", "/community"]) {
      const flight = await (await s.page.request.get(path, { headers: { rsc: "1" } })).text();
      expect(flight, path).not.toMatch(/"(lat|lon|lng|latitude|longitude|exactLocation|exact_location)"/);
      expect(flight, path).not.toMatch(/\b103\.8\d{3,}/); // a Singapore longitude at coordinate precision
    }
  }
  // the map drawing is public geography only
  const geo = await (await g.page.request.get("/map/yishun.json")).text();
  expect(geo).not.toMatch(/Mochi|Oreo|Kopi|Ginger|Pepper|Kaya/);
  expect(geo).toContain("OpenStreetMap");
  await aisha.context.close();
  await g.context.close();
});

test("caretaker: the report form is one tap from Home, and from a selected cat it arrives filled in", async ({ page }) => {
  await signIn(page, "Chitra");
  await homeReady(page);
  await expect(page.getByTestId("home-mode")).toHaveText("Demo data");
  await page.getByTestId("home-report").click(); // 1 tap
  taps["report form from Home"] = 1;
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.locator("form").first()).toBeVisible();
  await page.goto("/");
  const chosen = await selectCat(page, "Kopi");
  await page.getByTestId("cat-sheet").getByRole("link", { name: "Report", exact: true }).click();
  taps["report form about a chosen cat"] = chosen + 1; // 2 taps with a cat chosen
  expect(chosen + 1).toBe(2);
  await expect(page).toHaveURL(/\/report\?cat=[0-9a-f-]{36}/);
  await expect(page.locator("#report-cat option:checked")).toHaveText("Kopi");
});

test("keyboard: a marker can be reached and opened, focus moves to the sheet, Escape returns it", async ({ page }) => {
  await enterAsGuest(page);
  await homeReady(page);
  const marker = page.getByTestId("marker-Kopi");
  await marker.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("cat-sheet").getByRole("heading", { level: 2 })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("cat-sheet")).toHaveCount(0);
  await expect(marker).toBeFocused();
  // a cluster the same way: Enter opens its list with focus on the heading, Escape hands focus back
  const cluster = page.getByTestId("cluster-Yishun Park");
  await cluster.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("zone-sheet").getByRole("heading", { level: 2 })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("zone-sheet")).toHaveCount(0);
  await expect(cluster).toBeFocused();
  // the map itself moves with the arrow keys and zooms with buttons; nothing needs a pinch or a drag
  const before = await page.getByTestId("marker-Kopi").boundingBox();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByTestId("yishun-map").focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await page.getByTestId("marker-Kopi").boundingBox())?.x).not.toBe(before!.x);
  await page.getByRole("button", { name: "Show all cats on the map" }).click();
  for (const name of ["Ginger", "Kopi", "Oreo", "Pepper"]) await expect(page.getByTestId(`marker-${name}`)).toBeInViewport();
});

test("if the street drawing fails to load, cats, areas and the list still work", async ({ browser }) => {
  const context = await browser.newContext();
  const page = waitForApp(await context.newPage());
  await page.route("**/map/yishun.json", (r) => r.abort());
  await enterAsGuest(page);
  await expect(page.getByText("The street drawing didn't load.")).toBeVisible();
  await expect(page.getByTestId("marker-Oreo")).toBeVisible();
  await page.getByTestId("marker-Oreo").click(); // pins still open their sheet without the drawing
  await expect(page.getByTestId("cat-sheet").getByRole("heading", { level: 2 })).toHaveText("Oreo");
  await page.getByRole("button", { name: "Close Oreo" }).click();
  await page.getByRole("button", { name: "Open the list" }).click();
  await expect(page.getByTestId("home-list").getByTestId("row-Oreo")).toBeVisible();
  await context.close();
});

for (const [w, h, label] of [[320, 568, "320"], [360, 740, "360"], [390, 844, "390"], [430, 932, "430"], [844, 390, "landscape"], [768, 1024, "tablet"], [1280, 800, "desktop"], [1440, 900, "desktop-1440"]] as const) {
  test(`Home holds at ${label} (${w}×${h}): no overflow, markers on the map, the sheet usable`, async ({ browser }) => {
    const g = await guestSession(browser, { viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 1024 });
    const page = g.page;
    await homeReady(page);
    const check = async (state: string) => {
      const m = await page.evaluate(() => {
        const map = document.querySelector('[data-testid="yishun-map"]')!.getBoundingClientRect();
        return { map: { w: map.width, h: map.height }, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: window.innerWidth, ih: window.innerHeight };
      });
      expect(m.sw, `${state}: sideways scroll`).toBeLessThanOrEqual(m.iw);
      expect(m.sh, `${state}: page scroll`).toBeLessThanOrEqual(m.ih + 1);
      expect(m.map.h, `${state}: map height`).toBeGreaterThan(110);
      // as before the redesign: nothing on Home under 44px here. The brief's 48px is measured control by control,
      // with the navigation, in "the primary navigation and every Home control is at least 48px".
      expect(await smallTargets(page, HOME_ONLY, 44), `${state}: small targets`).toEqual([]);
      // the five destinations are all on screen at every size
      await expect(mainNav(page)).toHaveCount(1);
      for (const name of NAV) await expect(mainNav(page).getByRole("link", { name, exact: true }), `${state}: ${name} tab`).toBeInViewport({ ratio: 0.99 });
    };
    await check("collapsed");
    // the bottom panel and the shortcut row are on screen, whole
    if (GAME_ON) await expect(page.getByTestId("meet-invite")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("needs-help-filter")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("home-report")).toBeInViewport({ ratio: 1 });
    for (const name of ["Ginger", "Kopi", "Oreo", "Pepper"]) await expect(page.getByTestId(`marker-${name}`)).toBeInViewport();
    await page.screenshot({ path: `${shots}/home-${label}.png` });
    // Every pin can be tapped in the opening view: none lies under the shortcut row or the bottom panel. Soft, so a
    // covered pin is reported by name and the rest of this size is still checked.
    const covered: string[] = [];
    for (const pin of await page.getByTestId("yishun-map").locator("ul button").all()) {
      const name = (await pin.getAttribute("data-testid")) ?? "";
      const what = await pin.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(28, r.height / 2)); // the middle of the photo
        if (!top) return "is off the screen";
        if (el.contains(top)) return "";
        const by = top.closest("[data-testid]");
        return `is under ${by?.getAttribute("data-testid") ?? top.tagName.toLowerCase()}`;
      });
      if (what) covered.push(`${name} ${what}`);
    }
    measures[`pins not tappable in the opening view (${label})`] = covered;
    expect.soft(covered, `${label}: pins that cannot be tapped in the opening view`).toEqual([]);
    // choose Oreo: by its pin, as before; where the pin is covered (reported above), by the keyboard, so that the
    // sheet is still checked at this size
    const oreo = page.getByTestId("marker-Oreo");
    if (covered.some((c) => c.startsWith("marker-Oreo"))) { await oreo.focus(); await page.keyboard.press("Enter"); } else await oreo.click();
    await expect(page.getByTestId("cat-sheet").getByRole("button", { name: "Sighting", exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("marker-Oreo")).toBeInViewport({ ratio: 0.9 });
    await check("selected");
    await page.getByTestId("cat-sheet").getByRole("button", { name: "Sighting", exact: true }).click();
    await expect(page.getByRole("button", { name: "Save sighting" })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `${shots}/home-${label}-sighting.png` });
    await g.context.close();
  });
}

test("variation B (no strip, step through cats in the sheet) is a working view, recorded for the comparison", async ({ page }) => {
  await enterAsGuest(page);
  await page.goto("/?v=b");
  await homeReady(page);
  await expect(page.getByTestId("home")).toHaveAttribute("data-variant", "b");
  await expect(page.getByTestId("photo-strip")).toHaveCount(0);
  const collapsed = await page.evaluate(() => ({ map: document.querySelector('[data-testid="yishun-map"]')!.getBoundingClientRect().height, sheet: document.querySelector('[data-testid="sheet"]')!.getBoundingClientRect().height }));
  await page.screenshot({ path: `${shots}/b-collapsed-390.png` });
  // with the collection tray as the resting panel there is no "Start with…" line any more: a pin opens the sheet
  await page.getByTestId("marker-Kopi").click();
  const sheet = page.getByTestId("cat-sheet");
  await expect(sheet.getByText(/^\d of 6$/)).toBeVisible();
  await expect(sheet.getByRole("group", { name: "Step through cats" })).toBeVisible();
  const selected = await page.evaluate(() => ({ map: document.querySelector('[data-testid="yishun-map"]')!.getBoundingClientRect().height, sheet: document.querySelector('[data-testid="sheet"]')!.getBoundingClientRect().height }));
  await page.screenshot({ path: `${shots}/b-selected-390.png` });
  measures["variation B"] = { collapsed: { mapHeight: Math.round(collapsed.map), sheetHeight: Math.round(collapsed.sheet) }, selected: { mapHeight: Math.round(selected.map), sheetHeight: Math.round(selected.sheet) } };
  // reaching a named cat that is not next in line: count the taps
  let n = 0;
  const title = sheet.getByRole("heading", { level: 2 });
  const seen = new Set<string>([await title.innerText()]);
  while ((await title.innerText()) !== "Pepper" && n < 8) {
    const before = await title.innerText();
    await sheet.getByRole("button", { name: "Next cat" }).click();
    await expect(title).not.toHaveText(before); // wait for the step to land before counting the next one
    seen.add(await title.innerText());
    n++;
  }
  await expect(title).toHaveText("Pepper");
  expect(seen.size).toBe(n + 1); // every step showed a different cat
  taps["variation B: steps from the first cat to Pepper"] = n;
  taps["variation A: taps to reach Pepper from its pin"] = 1;
  expect(n).toBeGreaterThan(1);
  // stepping wraps round and comes back
  await sheet.getByRole("button", { name: "Previous cat" }).click();
  await expect(title).not.toHaveText("Pepper");
  await sheet.getByRole("button", { name: "Next cat" }).click();
  await expect(title).toHaveText("Pepper");
  await sheet.getByRole("button", { name: "Feed", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm fed" })).toBeVisible();
});
