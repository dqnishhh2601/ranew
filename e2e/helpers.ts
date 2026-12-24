import { expect, test as base, type Browser, type BrowserContext, type Page } from "@playwright/test";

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
  return page;
}

export const test = base.extend({
  page: async ({ page }, provide) => { await provide(waitForApp(page)); }, // "provide" is Playwright's fixture callback (usually named use)
});

export type Persona = "Aisha" | "Ben" | "Mei" | "Chitra" | "Devi" | "Omar";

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

/** "Continue as guest" from the entry screen: one tap. */
export async function enterAsGuest(page: Page): Promise<void> {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /Continue as guest/ }).click();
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

export async function openCat(page: Page, name: string): Promise<string> {
  await page.goto("/cats");
  await page.getByTestId("cat-grid").getByRole("link", { name: new RegExp(name) }).first().click();
  await page.waitForURL(/\/cats\/[0-9a-f-]{36}/);
  return page.url().match(/cats\/([0-9a-f-]{36})/)![1];
}

export const photo = (rel: string) => `assets/cats/${rel}`;
