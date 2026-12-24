// Release checks for the entry screen, guest demo and the map-first Home, in a real browser against a production
// build. Runs first, on the freshly seeded picture. Everything a guest does here stays in that guest's sandbox,
// so the shared demo data is exactly as seeded when the later files start.
import { mkdirSync, writeFileSync } from "node:fs";
import { enterAsGuest, expect, guestSession, homeReady, session, signIn, test, waitForApp } from "./helpers";

const shots = "docs/evidence/release/home";
mkdirSync(shots, { recursive: true });
const taps: Record<string, number> = {};
const measures: Record<string, unknown> = {};
test.afterAll(() => {
  writeFileSync(`${shots}/measurements.json`, JSON.stringify({ taps, ...measures }, null, 2) + "\n");
});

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
  const guest = page.getByRole("button", { name: /Continue as guest/ });
  await expect(guest).toContainText("Demo");
  const body = await page.locator("body").innerText();
  expect(body).not.toMatch(/Try the demo|moderator|Mei|Aisha|Willow|Continue as (?!guest)/i);
  await page.screenshot({ path: `${shots}/entry-390.png` });

  await page.getByRole("link", { name: "Log in as caretaker" }).click();
  await expect(page.locator("#email")).toBeVisible();
  await expect(page.getByRole("button", { name: "Log in", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome!");
});

test("guest entry is one tap and lands on the Yishun map", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /Continue as guest/ }).click(); // the one tap
  taps["guest entry"] = 1;
  await expect(page).toHaveURL(/\/$/);
  await homeReady(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Yishun");
  await expect(page.getByText("Demo data · Guest")).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Main" }).first();
  await expect(nav.getByRole("link")).toHaveText(["Map", "Cats", "Identify", "Photos", "Me"]);
  await expect(nav.getByRole("link", { name: "Map" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Identify" }).click(); // Identify is one tap from a primary tab
  await expect(page).toHaveURL(/\/identify/);
  taps["identify from a primary tab"] = 1;
});

test("Home at phone size: the map dominates, nothing scrolls, and the seeded picture is right", async ({ page }) => {
  // count any use of the browser's location API from the first script onwards
  await page.addInitScript(() => {
    const w = window as unknown as { __geo: number };
    w.__geo = 0;
    const geo = navigator.geolocation as unknown as Record<string, (...a: unknown[]) => unknown> | undefined;
    if (!geo) return;
    for (const k of ["getCurrentPosition", "watchPosition"]) {
      const original = geo[k];
      geo[k] = function (this: unknown, ...a: unknown[]) { w.__geo++; return original.apply(this, a); };
    }
  });
  await enterAsGuest(page);
  await homeReady(page);
  const vp = page.viewportSize()!;
  const m = await page.evaluate(() => {
    const box = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
    return { map: box("yishun-map").height, strip: box("photo-strip").height, sheet: box("sheet").height, scroll: document.documentElement.scrollHeight, inner: window.innerHeight, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  expect(m.scroll).toBeLessThanOrEqual(m.inner + 1); // one screen, no page scroll
  expect(m.sw).toBeLessThanOrEqual(m.iw);
  expect(m.map).toBeGreaterThan(vp.height * 0.5);
  expect(m.map).toBeGreaterThan(3 * (m.strip + m.sheet) / 2);
  measures["collapsed (kept variation)"] = { viewport: vp, mapHeight: Math.round(m.map), stripHeight: Math.round(m.strip), sheetHeight: Math.round(m.sheet) };

  await expect(page.getByTestId("map-caption")).toHaveText("Last seen · Approximate areas");
  await expect(page.getByTestId("map-attribution")).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
  await expect(page.getByTestId("needs-help-line")).toHaveText("3 cats need a check");
  await expect(page.getByTestId("needs-help-count")).toHaveText("3");
  // four single markers and one cluster, every one inside the map
  const map = page.getByTestId("yishun-map");
  for (const name of ["Ginger", "Kopi", "Oreo", "Pepper"]) await expect(map.getByTestId(`marker-${name}`)).toBeVisible();
  await expect(map.getByTestId("marker-Kopi")).toHaveAttribute("data-needs-help", "1");
  await expect(map.getByTestId("marker-Oreo")).toHaveAccessibleName(/Oreo, Khatib\. Last seen 4 days ago .*Needs a check: Last seen 4 days ago/);
  await expect(map.getByTestId("marker-Ginger")).toHaveAttribute("data-needs-help", "0");
  const cluster = map.getByTestId("cluster-Yishun Park");
  await expect(cluster).toHaveAttribute("data-count", "2");
  await expect(cluster).toHaveAttribute("data-attention", "1");
  await expect(cluster).toHaveAccessibleName("2 cats last seen around Yishun Park, 1 needs a check. Show them");
  const mapBox = (await map.boundingBox())!;
  for (const b of await map.locator("ul button").all()) {
    const r = (await b.boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(mapBox.x - 1);
    expect(r.x + r.width).toBeLessThanOrEqual(mapBox.x + mapBox.width + 1);
    expect(r.y).toBeGreaterThanOrEqual(mapBox.y - 1);
    expect(r.y + r.height).toBeLessThanOrEqual(mapBox.y + mapBox.height + 1);
  }
  // no location permission is ever requested, and there is no "you are here"
  expect(await page.evaluate(() => (window as unknown as { __geo?: number }).__geo ?? 0)).toBe(0);
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/language model|more than one reason|Willow/i);
  await page.screenshot({ path: `${shots}/a-collapsed-390.png` });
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
  await expect(page.getByTestId("strip-Oreo")).toHaveAttribute("aria-pressed", "true"); // the strip follows the map
  await expect(page.getByTestId("marker-Oreo")).toBeInViewport({ ratio: 1 });
  const m = await page.evaluate(() => ({ map: document.querySelector('[data-testid="yishun-map"]')!.getBoundingClientRect().height, sheet: document.querySelector('[data-testid="sheet"]')!.getBoundingClientRect().height }));
  measures["selected (kept variation)"] = { mapHeight: Math.round(m.map), sheetHeight: Math.round(m.sheet) };
  await page.screenshot({ path: `${shots}/a-selected-390.png` });

  // the strip drives the map too, without piling up history entries
  await page.getByTestId("strip-Ginger").click();
  await expect(page.getByTestId("marker-Ginger")).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.getByRole("heading", { level: 2 })).toHaveText("Ginger");

  await page.reload();
  await expect(page.getByTestId("cat-sheet").getByRole("heading", { level: 2 })).toHaveText("Ginger");
  await page.getByTestId("strip-Kaya").click();
  await page.goBack(); // browser Back closes the sheet rather than leaving the app
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("cat-sheet")).toHaveCount(0);
  await expect(page.getByTestId("needs-help-line")).toBeVisible();
});

test("a cluster opens a photo list; the Needs help filter and List agree with the map", async ({ page }) => {
  await enterAsGuest(page);
  await homeReady(page);
  await page.getByTestId("cluster-Yishun Park").click();
  const zone = page.getByTestId("zone-sheet");
  await expect(zone.getByRole("heading", { level: 2 })).toHaveText("Yishun Park · 2 cats");
  await expect(zone.getByRole("button")).toHaveCount(3); // Close, Kaya, Mochi
  await zone.getByTestId("row-Mochi").click();
  await expect(page.getByTestId("cat-sheet").getByRole("heading", { level: 2 })).toHaveText("Mochi");
  await expect(page.getByTestId("cat-sheet").getByTestId("cat-reason")).toContainText("No feed logged today");
  await page.getByRole("button", { name: "Close Mochi" }).click();
  await expect(page.getByTestId("cat-sheet")).toHaveCount(0);

  const filter = page.getByTestId("needs-help-filter");
  await filter.click();
  await expect(filter).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("photo-strip").getByRole("button")).toHaveCount(3);
  await expect(page.getByTestId("marker-Ginger")).toHaveCount(0);
  await expect(page.getByTestId("marker-Pepper")).toHaveCount(0);
  await expect(page.getByTestId("marker-Kopi")).toBeVisible();
  await expect(page.getByTestId("marker-Mochi")).toBeVisible(); // alone in its zone once Kaya is filtered out

  await page.getByRole("button", { name: "List", exact: true }).click();
  const list = page.getByTestId("home-list");
  await expect(list.getByRole("heading", { level: 2 }).first()).toHaveText("Cats that need a check");
  await expect(list.locator("ul").first().getByRole("button")).toHaveCount(3);
  await page.getByTestId("needs-help-filter").click();
  await expect(list.locator("ul").first().getByRole("button")).toHaveCount(6);
  // area, then the one reason, said once (the reason already is "Last seen 4 days ago", so it is not repeated)
  const oreoRow = (await list.getByTestId("row-Oreo").innerText()).replace(/\s+/g, " ");
  expect(oreoRow).toContain("Khatib");
  expect(oreoRow.match(/Last seen 4 days ago/g)?.length).toBe(1);
  await expect(page.getByTestId("photo-strip")).toHaveCount(0); // the list already shows every face
  await expect(list.getByText("Recent activity")).toBeVisible();
  await page.screenshot({ path: `${shots}/list-390.png` });
  // List is a complete alternative to the map: selecting works from here too
  await list.getByTestId("row-Pepper").click();
  await expect(page.getByTestId("cat-sheet").getByRole("heading", { level: 2 })).toHaveText("Pepper");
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
  await g.page.reload();
  await expect(g.page.getByTestId("cat-last-seen")).toContainText("Last seen today");
  await expect(g.page.getByTestId("needs-help-count")).toHaveText("2");

  // nobody else sees it: not another guest, not a caretaker
  const other = await guestSession(browser);
  await expect(other.page.getByTestId("needs-help-count")).toHaveText("3");
  const aisha = await session(browser, "Aisha");
  await expect(aisha.page.getByTestId("needs-help-count")).toHaveText("3");
  await aisha.page.getByTestId("marker-Oreo").click();
  await expect(aisha.page.getByTestId("cat-last-seen")).toHaveText("Last seen 4 days ago");
  await aisha.context.close();
  await other.context.close();

  // Undo removes it again
  await g.page.getByTestId("marker-Oreo").click();
  await g.page.getByTestId("cat-sheet").getByRole("button", { name: "Feed", exact: true }).click();
  await expect(g.page.getByText(/Food left without seeing the cat doesn.t change/)).toBeVisible();
  await g.page.getByRole("button", { name: "Confirm fed" }).click();
  taps["selected cat to saved feed"] = 2;
  await expect(g.page.getByTestId("saved-bar")).toContainText("Practice log saved: Oreo fed");
  await g.page.getByTestId("saved-bar").getByRole("button", { name: "Undo" }).click();
  await expect(g.page.getByTestId("saved-bar")).toContainText("Removed");
  await g.context.close();
});

test("guest: no uploads, reports, edits or moderation, by page and by direct request", async ({ browser }) => {
  const g = await guestSession(browser);
  for (const [url, what] of [["/report", "Reporting a concern"], ["/photos/new", "Adding photos"], ["/cats/new", "Adding or editing a cat"], ["/log", "The full care log"], ["/me/reports", "Reporting a concern"]] as const) {
    await g.page.goto(url);
    await expect(g.page).toHaveURL(/\/guest\?for=/);
    await expect(g.page.getByRole("heading", { level: 1 })).toHaveText(`${what} needs a caretaker login`);
  }
  await g.page.goto("/moderation");
  await expect(g.page).toHaveURL(/\/me\?denied=moderation/);
  await g.page.goto("/demo-accounts"); // exists on the test server; a guest gains nothing from it without choosing to switch
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const origin = new URL(g.page.url()).origin;
  for (const path of ["/api/photos", "/api/identify", "/api/evidence"]) {
    const res = await g.page.request.post(path, { headers: { origin }, multipart: { photo: { name: "x.png", mimeType: "image/png", buffer: png }, file: { name: "x.png", mimeType: "image/png", buffer: png } } });
    expect([401, 403], `${path} → ${res.status()}`).toContain(res.status());
  }
  // from the sheet, Report explains instead of opening a real form
  await g.page.goto("/");
  await homeReady(g.page);
  await g.page.getByTestId("sheet").getByRole("link", { name: "Report" }).click();
  await expect(g.page).toHaveURL(/\/guest\?for=report/);
  await g.page.getByRole("link", { name: "Back to the map" }).click();
  await expect(g.page).toHaveURL(/\/$/);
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
  await expect(page.getByText("Demo data", { exact: true })).toBeVisible();
  await page.getByTestId("sheet").getByRole("link", { name: "Report" }).click(); // 1 tap
  taps["report form from Home"] = 1;
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.locator("form").first()).toBeVisible();
  await page.goto("/");
  await page.getByTestId("strip-Kopi").click();
  await page.getByTestId("cat-sheet").getByRole("link", { name: "Report" }).click(); // 2 taps with a cat chosen
  taps["report form about a chosen cat"] = 2;
  await expect(page).toHaveURL(/\/report\?cat=[0-9a-f-]{36}/);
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
  await page.getByRole("button", { name: "Open the list" }).click();
  await expect(page.getByTestId("home-list").getByTestId("row-Oreo")).toBeVisible();
  await context.close();
});

for (const [w, h, label] of [[320, 568, "320"], [360, 740, "360"], [390, 844, "390"], [430, 932, "430"], [844, 390, "landscape"], [768, 1024, "tablet"], [1280, 800, "desktop"]] as const) {
  test(`Home holds at ${label} (${w}×${h}): no overflow, markers on the map, the sheet usable`, async ({ browser }) => {
    const g = await guestSession(browser, { viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 1024 });
    const page = g.page;
    await homeReady(page);
    const check = async (state: string) => {
      const m = await page.evaluate(() => {
        const map = document.querySelector('[data-testid="yishun-map"]')!.getBoundingClientRect();
        const small = Array.from(document.querySelectorAll('[data-testid="home"] button, [data-testid="home"] a')).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.height < 44 || r.width < 44) && !el.closest('[data-testid="map-attribution"]') && el.getAttribute("data-testid") !== "map-attribution";
        }).map((el) => `${(el.textContent ?? "").trim().slice(0, 20) || el.getAttribute("aria-label")} ${Math.round(el.getBoundingClientRect().width)}×${Math.round(el.getBoundingClientRect().height)}`);
        return { map: { w: map.width, h: map.height }, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: window.innerWidth, ih: window.innerHeight, small };
      });
      expect(m.sw, `${state}: sideways scroll`).toBeLessThanOrEqual(m.iw);
      expect(m.sh, `${state}: page scroll`).toBeLessThanOrEqual(m.ih + 1);
      expect(m.map.h, `${state}: map height`).toBeGreaterThan(110);
      expect(m.small, `${state}: small targets`).toEqual([]);
    };
    await check("collapsed");
    for (const name of ["Ginger", "Kopi", "Oreo", "Pepper"]) await expect(page.getByTestId(`marker-${name}`)).toBeInViewport();
    await page.screenshot({ path: `${shots}/home-${label}.png` });
    await page.getByTestId("marker-Oreo").click();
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
  await page.getByRole("button", { name: /Start with Kopi/ }).click();
  const sheet = page.getByTestId("cat-sheet");
  await expect(sheet.getByText("1 of 6")).toBeVisible();
  const selected = await page.evaluate(() => ({ map: document.querySelector('[data-testid="yishun-map"]')!.getBoundingClientRect().height, sheet: document.querySelector('[data-testid="sheet"]')!.getBoundingClientRect().height }));
  await page.screenshot({ path: `${shots}/b-selected-390.png` });
  measures["variation B"] = { collapsed: { mapHeight: Math.round(collapsed.map), sheetHeight: Math.round(collapsed.sheet) }, selected: { mapHeight: Math.round(selected.map), sheetHeight: Math.round(selected.sheet) } };
  // reaching a named cat that is not next in line: count the taps
  let n = 0;
  const title = sheet.getByRole("heading", { level: 2 });
  while ((await title.innerText()) !== "Pepper" && n < 8) {
    const before = await title.innerText();
    await sheet.getByRole("button", { name: "Next cat" }).click();
    await expect(title).not.toHaveText(before); // wait for the step to land before counting the next one
    n++;
  }
  await expect(title).toHaveText("Pepper");
  taps["variation B: steps from the first cat to Pepper"] = n;
  taps["variation A: taps to reach Pepper from the strip"] = 1;
  expect(n).toBeGreaterThan(1);
  await sheet.getByRole("button", { name: "Feed", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm fed" })).toBeVisible();
});
