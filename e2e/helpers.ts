import { writeFileSync } from "node:fs";
import { expect, test as base, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";

export { expect };

/** After a full page load, wait until React has hydrated before interacting — on a slow machine a scripted
 *  tap or keystroke can otherwise land on server-rendered HTML that is not listening yet. */
export function waitForApp(page: Page): Page {
  const goto = page.goto.bind(page);
  const reload = page.reload.bind(page);
  // interactive, and the streamed content has replaced the loading skeleton
  const hydrated = () => page.waitForFunction(
    () => document.documentElement.dataset.hydrated === "1" && !document.querySelector('[role="status"][aria-label="Loading"]'),
    null, { timeout: 60_000 },
  ).catch(() => {});
  page.goto = (async (url: string, options?: Parameters<Page["goto"]>[1]) => { const r = await goto(url, options); await hydrated(); return r; }) as Page["goto"];
  page.reload = (async (options?: Parameters<Page["reload"]>[0]) => { const r = await reload(options); await hydrated(); return r; }) as Page["reload"];
  // Evidence screenshots overwrite files from the previous run. On Windows another program (a virus scanner, a file
  // indexer, an editor's preview) can hold such a file for a moment, and the write fails with EBUSY, EPERM or
  // "UNKNOWN: unknown error, open". That says nothing about the app, so a write to a path is tried again. A
  // screenshot that fails for any other reason, or keeps failing, still fails the test.
  const screenshot = page.screenshot.bind(page);
  page.screenshot = (async (options?: Parameters<Page["screenshot"]>[0]) => {
    for (let attempt = 1; ; attempt++) {
      try { return await screenshot(options); } catch (e) {
        if (!options?.path || attempt >= 4 || !/EBUSY|EPERM|UNKNOWN: unknown error, open/.test(String(e))) throw e;
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
  }) as Page["screenshot"];
  return page;
}

/** writeFileSync for evidence files, with the same patience for a file that another program holds for a moment. */
export function writeEvidence(file: string, text: string): void {
  for (let attempt = 1; ; attempt++) {
    try { writeFileSync(file, text); return; } catch (e) {
      if (attempt >= 4 || !/EBUSY|EPERM|UNKNOWN/.test(String(e))) throw e;
      const until = Date.now() + 400 * attempt;
      while (Date.now() < until) { /* a short synchronous pause: this runs in afterAll, outside any page */ }
    }
  }
}

export const test = base.extend({
  page: async ({ page }, provide) => { await provide(waitForApp(page)); }, // "provide" is Playwright's fixture callback (usually named use)
});

export type Persona = "Aisha" | "Ben" | "Mei" | "Chitra" | "Devi" | "Omar";

/** False only in the separate run against a server started with FIELDBOOK=0 (see 09-game-off.spec.ts), where cards, trays and the guest game must be absent. */
export const GAME_ON = process.env.FIELDBOOK !== "0";

/** The five primary destinations, in the order the bar shows them. */
export const NAV = ["Map", "Collection", "Scan", "Community", "Profile"] as const;

/** The primary navigation that is on screen: the bottom bar on phones and tablets, the side rail on wide screens. */
export const mainNav = (page: Page): Locator => page.locator('nav[aria-label="Main"]:visible');

export async function signIn(page: Page, who: Persona): Promise<void> {
  // The team's test-accounts page (off unless DEMO_PERSONA_LOGIN=1; the test server sets it). Visitors never see it.
  await page.goto("/demo-accounts");
  await page.getByRole("button", { name: new RegExp(`^Continue as ${who}\\b`) }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/demo-accounts"));
  await expect(page.getByRole("navigation").first()).toBeVisible();
}

/** A separate browser session (own cookies) signed in as a demo persona. */
export async function session(browser: Browser, who: Persona, options: Parameters<Browser["newContext"]>[0] = {}): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext(options);
  const page = waitForApp(await context.newPage());
  await signIn(page, who);
  return { context, page };
}

/** "Play as guest" from the entry screen: one tap. (A returning guest reads "Continue as guest" on the same button.) */
export async function enterAsGuest(page: Page): Promise<void> {
  await page.goto("/sign-in");
  await page.getByTestId("play-as-guest").click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect(page.getByTestId("yishun-map")).toBeVisible();
}

export async function guestSession(browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext(options);
  const page = waitForApp(await context.newPage());
  await enterAsGuest(page);
  return { context, page };
}

/** Home is ready once the map has drawn its streets and placed its markers. */
export async function homeReady(page: Page): Promise<void> {
  await expect(page.getByTestId("map-geography")).toBeVisible();
  await expect(page.getByTestId("yishun-map").getByRole("button").first()).toBeVisible();
}

/**
 * Choose a cat on Home the way a person would, and return how many taps it took. A cat alone in its area has its
 * own pin (one tap); cats that share an area sit behind one cluster (tap the cluster, then the cat in its list);
 * a cat that is not drawn (area hidden or unknown) is chosen from List.
 * While a sheet is already open it may lie over a pin; then the pin is reached with the keyboard instead, which
 * the map supports for exactly this reason. With no sheet open a pin must take a plain tap.
 */
export async function selectCat(page: Page, name: string): Promise<number> {
  await homeReady(page);
  const sheetOpen = async () => (await page.getByTestId("cat-sheet").count()) + (await page.getByTestId("zone-sheet").count()) > 0;
  const tap = async (target: Locator) => {
    if (!(await sheetOpen())) return target.click();
    try {
      await target.click({ timeout: 3000 });
    } catch {
      await target.focus();
      await page.keyboard.press("Enter");
    }
  };
  let taps = 0;
  const marker = page.getByTestId(`marker-${name}`);
  if (await marker.count()) {
    await tap(marker);
    taps = 1;
  } else {
    let found = false;
    const clusters = page.locator('[data-testid^="cluster-"]');
    for (let i = 0; i < (await clusters.count()) && !found; i++) {
      await tap(clusters.nth(i));
      taps++;
      await expect(clusters.nth(i)).toHaveAttribute("aria-expanded", "true");
      const row = page.getByTestId("zone-sheet").getByTestId(`row-${name}`);
      await expect(page.getByTestId("zone-sheet")).toBeVisible();
      if (await row.count()) {
        await row.click();
        taps++;
        found = true;
      }
    }
    if (!found) {
      await page.getByRole("button", { name: "List", exact: true }).click();
      await page.getByTestId("home-list").getByTestId(`row-${name}`).click();
      taps += 2;
    }
  }
  await expect(page.getByTestId("cat-sheet").getByRole("heading", { level: 2 })).toHaveText(name);
  return taps;
}

/** Count every use of the browser's location API from the first script onwards. Call before the first navigation. */
export async function watchLocationApi(target: Page | BrowserContext): Promise<void> {
  await target.addInitScript(() => {
    const w = window as unknown as { __geo: number };
    w.__geo = 0;
    const geo = navigator.geolocation as unknown as Record<string, (...a: unknown[]) => unknown> | undefined;
    if (geo) {
      for (const k of ["getCurrentPosition", "watchPosition"]) {
        const original = geo[k];
        geo[k] = function (this: unknown, ...a: unknown[]) { w.__geo++; return original.apply(this, a); };
      }
    }
    // asking whether location is allowed is also a use of it
    const perms = navigator.permissions as unknown as { query?: (d: { name: string }) => Promise<unknown> } | undefined;
    if (perms?.query) {
      const original = perms.query.bind(perms);
      perms.query = (d: { name: string }) => { if (d?.name === "geolocation") w.__geo++; return original(d); };
    }
  });
}
export const locationApiCalls = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __geo?: number }).__geo ?? 0);

/**
 * Controls in `scope` that are smaller than `min` CSS pixels in either direction, as readable strings.
 * The map's small licence link is left out: it is a legal notice, not a control of the app.
 */
export async function smallTargets(page: Page, scope: string, min = 48): Promise<string[]> {
  return page.evaluate(({ scope, min }) => Array.from(document.querySelectorAll(scope)).filter((el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    if (r.width === 0 || r.height === 0 || s.visibility === "hidden" || s.display === "none" || el.closest(".sr-only")) return false;
    if (el.getAttribute("data-testid") === "map-attribution") return false;
    return r.height < min - 0.5 || r.width < min - 0.5;
  }).map((el) => `${(el.textContent ?? "").trim().slice(0, 24) || el.getAttribute("aria-label") || el.tagName} ${Math.round(el.getBoundingClientRect().width)}×${Math.round(el.getBoundingClientRect().height)}`), { scope, min });
}

export async function openCat(page: Page, name: string): Promise<string> {
  await page.goto("/cats");
  await page.getByTestId("cat-grid").getByRole("link", { name: new RegExp(name) }).first().click();
  await page.waitForURL(/\/cats\/[0-9a-f-]{36}/);
  return page.url().match(/cats\/([0-9a-f-]{36})/)![1];
}

export const photo = (rel: string) => `assets/cats/${rel}`;
