// Baseline pictures of the interface as it stood at the start of the "game and recognition" brief.
// Usage: npx tsx scripts/capture/before.ts <base-url> <out-dir>
// It drives the running preview like a person would. It saves one first sighting as the demo neighbour Ben; run
// `npm run demo:reset` afterwards to put the fictional record back.
import { chromium, type Browser, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const [base = "http://localhost:3000", out = "docs/evidence/v3/before"] = process.argv.slice(2);
const SIZES = [{ name: "390x844", width: 390, height: 844 }, { name: "1440x900", width: 1440, height: 900 }];
const log: Record<string, string> = {};

async function ready(page: Page) {
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === "1" && !document.querySelector('[role="status"][aria-label="Loading"]'), null, { timeout: 60_000 }).catch(() => {});
  await page.evaluate(async () => {
    const pending = [...document.images].filter((i) => i.getBoundingClientRect().top < window.innerHeight && !i.complete);
    await Promise.all(pending.map((i) => new Promise((done) => { i.addEventListener("load", done, { once: true }); i.addEventListener("error", done, { once: true }); setTimeout(done, 8000); })));
  });
  await page.waitForTimeout(350);
}
async function go(page: Page, url: string) { await page.goto(base + url); await ready(page); }
async function snap(page: Page, size: string, name: string) {
  await ready(page);
  await page.screenshot({ path: path.join(out, size, `${name}.png`) });
  log[`${size}/${name}`] = new URL(page.url()).pathname;
}
async function step(size: string, name: string, fn: () => Promise<void>) {
  try { await fn(); } catch (e) { log[`${size}/${name}`] = `NOT CAPTURED: ${(e as Error).message.split("\n")[0].slice(0, 160)}`; }
}
async function persona(browser: Browser, size: (typeof SIZES)[number], who: string) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1, hasTouch: size.width < 1024 });
  const page = await context.newPage();
  await go(page, "/demo-accounts");
  await page.getByRole("button", { name: new RegExp(`^Continue as ${who}\\b`) }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/demo-accounts"));
  await ready(page);
  return { context, page };
}

const browser = await chromium.launch();
const health = await (await fetch(base + "/api/health")).json();
for (const size of SIZES) {
  mkdirSync(path.join(out, size.name), { recursive: true });
  const s = size.name;

  // ── guest ──
  const gctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1, hasTouch: size.width < 1024 });
  const g = await gctx.newPage();
  await step(s, "01-login", async () => { await go(g, "/sign-in"); await snap(g, s, "01-login"); });
  await step(s, "02-guest-home", async () => {
    await g.getByRole("button", { name: /Continue as guest/ }).click();
    await g.waitForURL((u) => u.pathname === "/");
    await g.getByTestId("map-geography").waitFor();
    await snap(g, s, "02-guest-home");
  });
  await step(s, "03-guest-selected-marker", async () => {
    await g.getByTestId("yishun-map").getByRole("button", { name: /Ginger/ }).first().click();
    await g.waitForTimeout(600);
    await snap(g, s, "03-guest-selected-marker");
  });
  await step(s, "04-guest-cats", async () => { await go(g, "/cats"); await snap(g, s, "04-guest-cats"); });
  await step(s, "05-guest-scan", async () => { await go(g, "/identify"); await snap(g, s, "05-guest-scan"); });
  await step(s, "06-guest-scan-result", async () => {
    await Promise.all([
      g.waitForResponse((r) => r.url().includes("/api/identify/example/") && r.request().method() === "POST", { timeout: 240_000 }),
      g.getByTestId("example-a").click(),
    ]);
    await g.waitForTimeout(800);
    await snap(g, s, "06-guest-scan-result");
  });
  await step(s, "07-guest-fieldbook", async () => { await go(g, "/me/fieldbook"); await snap(g, s, "07-guest-fieldbook"); });
  await step(s, "08-guest-me", async () => { await go(g, "/me"); await snap(g, s, "08-guest-me"); });
  await gctx.close();

  // ── caretaker (Aisha) ──
  const a = await persona(browser, size, "Aisha");
  await step(s, "10-owner-home", async () => { await go(a.page, "/"); await a.page.getByTestId("map-geography").waitFor(); await snap(a.page, s, "10-owner-home"); });
  await step(s, "11-owner-selected-marker", async () => {
    await a.page.getByTestId("yishun-map").getByRole("button", { name: /Kopi/ }).first().click();
    await a.page.waitForTimeout(600);
    await snap(a.page, s, "11-owner-selected-marker");
  });
  await step(s, "12-owner-cats", async () => { await go(a.page, "/cats"); await snap(a.page, s, "12-owner-cats"); });
  await step(s, "13-owner-scan", async () => { await go(a.page, "/identify"); await snap(a.page, s, "13-owner-scan"); });
  await step(s, "14-owner-scan-result", async () => {
    await a.page.getByTestId("identify-file").setInputFiles("assets/cats/known/pepper/pepper_06.jpg");
    await a.page.getByTestId("identify-submit").click();
    await a.page.getByTestId("identify-result").waitFor({ timeout: 240_000 });
    await a.page.waitForTimeout(800);
    await snap(a.page, s, "14-owner-scan-result");
  });
  await step(s, "15-owner-fieldbook", async () => { await go(a.page, "/me/fieldbook"); await snap(a.page, s, "15-owner-fieldbook"); });
  await step(s, "16-card-stage", async () => {
    const links = a.page.getByRole("link", { name: /'s card$/ });
    const n = await links.count();
    const hrefs: string[] = [];
    for (let i = 0; i < n; i++) hrefs.push((await links.nth(i).getAttribute("href"))!);
    for (const [i, href] of hrefs.entries()) { await go(a.page, href); const stage = (await a.page.getByTestId("fieldbook-card").getAttribute("data-stage").catch(() => null)) ?? `card${i}`; await snap(a.page, s, `16-card-${i}-${stage}`); }
    if (!n) throw new Error("Aisha has no cards");
  });
  await step(s, "17-weekly-tasks", async () => { await go(a.page, "/tasks"); await snap(a.page, s, "17-weekly-tasks"); });
  await step(s, "18-owner-me", async () => { await go(a.page, "/me"); await snap(a.page, s, "18-owner-me"); });
  await a.context.close();

  // ── moderator (Mei) ──
  const m = await persona(browser, size, "Mei");
  await step(s, "20-moderator", async () => { await go(m.page, "/moderation"); await snap(m.page, s, "20-moderator"); });
  await step(s, "21-review-answers", async () => { await go(m.page, "/tasks/review"); await snap(m.page, s, "21-review-answers"); });
  await m.context.close();

  // ── first encounter (Ben), phone size only: it changes the record ──
  if (size.width === 390) {
    const b = await persona(browser, size, "Ben");
    await step(s, "30-first-encounter", async () => {
      await go(b.page, "/cats");
      await b.page.getByTestId("cat-grid").getByRole("link", { name: /Ginger/ }).first().click();
      await b.page.waitForURL(/\/cats\/[0-9a-f-]{36}/);
      const id = b.page.url().match(/cats\/([0-9a-f-]{36})/)![1];
      await go(b.page, `/cats/${id}/log`);
      await b.page.getByRole("button", { name: "Seen", exact: true }).click();
      await b.page.getByTestId("save-log").click();
      await b.page.getByTestId("stamp-toast").waitFor({ timeout: 30_000 });
      await snap(b.page, s, "30-first-encounter");
      await go(b.page, `/me/fieldbook/${id}`);
      await snap(b.page, s, "31-card-met");
    });
    await b.context.close();
  }
}
await browser.close();
writeFileSync(path.join(out, "capture.json"), JSON.stringify({ capturedAt: new Date().toISOString(), base: new URL(base).host, build: health.build, shots: log }, null, 2));
const missed = Object.entries(log).filter(([, v]) => v.startsWith("NOT CAPTURED"));
console.log(`${Object.keys(log).length - missed.length} captured, ${missed.length} not captured`);
for (const [k, v] of missed) console.log("  " + k + ": " + v);
