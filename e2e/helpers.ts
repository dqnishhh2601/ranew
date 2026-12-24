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
  await page.goto("/sign-in");
  const button = page.getByRole("button", { name: new RegExp(`^(Continue as ${who}|${who} ·)`) }); // secondary roles are listed as "Name · role"
  if (!(await button.isVisible().catch(() => false))) await page.getByText("More demo roles").click();
  await button.click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
  await expect(page.getByRole("navigation").first()).toBeVisible();
}

/** A separate browser session (own cookies) signed in as a demo persona. */
export async function session(browser: Browser, who: Persona, options: Parameters<Browser["newContext"]>[0] = {}): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext(options);
  const page = waitForApp(await context.newPage());
  await signIn(page, who);
  return { context, page };
}

export async function openCat(page: Page, name: string): Promise<string> {
  await page.goto("/cats");
  await page.getByTestId("cat-grid").getByRole("link", { name: new RegExp(name) }).first().click();
  await page.waitForURL(/\/cats\/[0-9a-f-]{36}/);
  return page.url().match(/cats\/([0-9a-f-]{36})/)![1];
}

export const photo = (rel: string) => `assets/cats/${rel}`;
