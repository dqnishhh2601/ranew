// Accessibility scan (axe-core, WCAG 2.x A/AA rules), touch-target sizes, horizontal overflow at five widths,
// and screenshots for the evidence folder. Automated checks find a subset of accessibility problems; the
// manual checks that were and were not done are listed in docs/evidence/accessibility.md.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, mainNav, NAV, openCat, signIn, test, waitForApp } from "./helpers";

const WIDTHS = [[320, 640], [390, 844], [430, 932], [768, 1024], [1280, 800]] as const;
const shots = "docs/evidence/screenshots";

/** Every main screen a signed-in member has. The five tabs come first; the screens that kept their old addresses follow. */
async function pages(page: Page): Promise<[string, string][]> {
  const cat = await openCat(page, "Kopi");
  const kaya = await openCat(page, "Kaya"); // a cat with open requests, and a seeded card for Aisha
  return [
    ["home", "/"], ["home-selected", `/?cat=${cat}`], ["home-list", "/?view=list"], ["home-area", "/"],
    ["collection", "/collection"], ["collection-card", `/collection/${kaya}`], ["scan", "/scan"], ["community", "/community"], ["me", "/me"],
    ["cats", "/cats"], ["cat-profile", `/cats/${cat}`], ["log-care", `/cats/${cat}/log?action=fed`], ["smart-log", "/log"],
    ["add", "/add"], ["photos", "/photos"], ["share-photo", "/photos/new"], ["report", "/report"],
    ["my-reports", "/me/reports"], ["neighbours-reports", "/reports"], ["verification", "/me/verification"], ["moderation", "/moderation"], ["merge", "/moderation/merge"],
    ["bio", `/cats/${cat}/bio`], ["new-cat", "/cats/new"], ["cat-edit", `/cats/${cat}/edit`], ["tasks", "/tasks"], ["tasks-review", "/tasks/review"],
  ];
}

/** Screens that are a state of a page rather than an address: put the page into that state. */
async function arrange(page: Page, label: string) {
  if (label === "home-area") {
    // an area's list of cats, opened from its cluster
    await page.locator('[data-testid^="cluster-"]').first().click();
    await expect(page.getByTestId("zone-sheet")).toBeVisible();
  }
  if (label === "scan-sighting") {
    await page.getByTestId("identify-search").fill("o");
    await page.getByTestId("manual-results").getByRole("button").first().click();
    await expect(page.getByTestId("scan-sighting")).toBeVisible();
  }
}

async function settle(page: Page) {
  await page.waitForLoadState("load").catch(() => {});
  // never judge (or photograph) a loading skeleton: every check below must see the real screen
  await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator("main h1").first()).toBeVisible();
  // images already requested get a moment to finish; lazy ones further down never load until scrolled, so cap the wait
  await page.evaluate(() => Promise.race([
    Promise.all(Array.from(document.images).filter((i) => !i.complete && i.loading !== "lazy").map((i) => new Promise((r) => { i.onload = i.onerror = r; }))),
    new Promise((r) => setTimeout(r, 4000)),
  ]));
}

test("no WCAG A/AA violations found by axe on any main screen", async ({ page }) => {
  test.setTimeout(300_000);
  const failures: string[] = [];
  await page.goto("/sign-in");
  const scan = async (label: string) => {
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    for (const v of r.violations) failures.push(`${label}: ${v.id} (${v.impact}) ×${v.nodes.length} — ${v.nodes[0].target.join(" ")} — ${v.nodes[0].failureSummary?.split("\n")[1]?.trim() ?? ""}`);
  };
  let scanned = 0;
  await scan("entry");
  await page.goto("/sign-in?login=1");
  await scan("log-in");
  await page.goto("/sign-up");
  await scan("sign-up");
  scanned += 3;
  // the guest's screens, before anything is collected: Home with the invitation, the explanation page, Scan with its
  // samples, the empty album, Community with its simulated week, and Profile with the guest controls
  await page.goto("/sign-in");
  await page.getByTestId("play-as-guest").click();
  await page.waitForURL((u) => u.pathname === "/");
  for (const [label, url] of [["guest-home", "/"], ["guest-explainer", "/guest?for=photo"], ["guest-report", "/report"], ["guest-my-reports", "/me/reports"], ["guest-scan", "/scan"], ["guest-collection-empty", "/collection"], ["guest-community", "/community"], ["guest-me", "/me"]] as const) {
    await page.goto(url);
    await settle(page);
    await scan(label);
    scanned++;
  }
  // the guest game, screen by screen as it is played: scripted encounter, the separate sighting step, the reveal,
  // the album with a card, the card, a task, a wrong answer, the simulated review, the grown card, the next-day stop
  await page.goto("/");
  await page.getByTestId("meet-invite").click();
  await expect(page.getByTestId("identify-result")).toHaveAttribute("data-status", "scripted");
  await scan("guest-scripted-encounter");
  await page.getByTestId("identify-yes").click();
  await expect(page.getByTestId("scan-sighting")).toBeVisible();
  await scan("guest-sighting-step");
  await page.getByTestId("confirm-sighting").click();
  await expect(page.getByTestId("reveal")).toHaveAttribute("data-stage", "met");
  await scan("guest-met-reveal");
  const guestCard = new URL(page.url()).pathname;
  await page.goto("/collection");
  await settle(page);
  await scan("guest-collection");
  await page.goto(guestCard);
  await settle(page);
  await scan("guest-card");
  await page.goto(`${guestCard}/help`);
  await expect(page.getByTestId("guest-task")).toBeVisible();
  await scan("guest-task");
  // answer in order until one is accepted; the first refusal is scanned too (its message takes focus)
  let refused = false;
  for (const id of ["a", "b", "c"]) {
    await page.getByTestId(`option-${id}`).check();
    await page.getByTestId("task-submit").click();
    await expect(page.getByTestId("sim-review").or(page.locator(`[data-testid="task-feedback"][data-option="${id}"]`))).toBeVisible();
    if (await page.getByTestId("sim-review").count()) break;
    if (!refused) { refused = true; await scan("guest-task-wrong-answer"); scanned++; }
  }
  await expect(page.getByTestId("sim-review")).toBeVisible();
  await scan("guest-simulated-review");
  await page.getByTestId("see-change").click();
  await expect(page.getByTestId("reveal")).toHaveAttribute("data-stage", "helping");
  await scan("guest-helping-reveal");
  await page.goto(`${guestCard}/help`);
  await expect(page.getByTestId("task-unavailable")).toHaveAttribute("data-reason", "done_today");
  await scan("guest-task-done-today");
  await page.goto(guestCard);
  await settle(page);
  await expect(page.getByTestId("stage-compare")).toBeVisible();
  await scan("guest-card-helping");
  await page.goto("/me");
  await page.getByTestId("guest-reset").click();
  await expect(page.getByTestId("reset-confirm")).toBeVisible();
  await scan("guest-reset-confirm");
  scanned += 12;
  await page.context().clearCookies();
  await signIn(page, "Aisha"); // a caretaker with a card: the album and a card as a member sees them
  for (const [label, url] of (await pages(page)).filter(([l]) => l.startsWith("collection"))) {
    await page.goto(url);
    await settle(page);
    await scan(`aisha-${label}`);
    scanned++;
  }
  await page.goto("/scan");
  await arrange(page, "scan-sighting");
  await scan("scan-sighting-step");
  scanned++;
  await page.context().clearCookies();
  await signIn(page, "Mei");
  for (const [label, url] of await pages(page)) {
    await page.goto(url);
    await settle(page);
    await arrange(page, label);
    await scan(label);
    scanned++;
  }
  test.info().annotations.push({ type: "axe-pages-scanned", description: String(scanned) });
  expect(failures, failures.join("\n")).toEqual([]);
});

test("controls are large enough to tap and form text is at least 16px", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, "Mei");
  const problems: string[] = [];
  // the primary navigation is on every one of these screens: five tabs, each at least 48px both ways
  const tabs = await mainNav(page).getByRole("link").evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { name: (el.textContent ?? "").trim(), w: r.width, h: r.height }; }));
  expect(tabs.map((t) => t.name)).toEqual([...NAV]);
  for (const t of tabs) if (t.w < 48 || t.h < 48) problems.push(`nav: ${t.name} ${Math.round(t.w)}×${Math.round(t.h)}`);
  for (const [label, url] of await pages(page)) {
    await page.goto(url);
    await settle(page);
    await arrange(page, label);
    const found = await page.evaluate(() => {
      const out: string[] = [];
      const visible = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
      for (const el of Array.from(document.querySelectorAll("button, [role=button], nav a, select, input:not([type=hidden]):not([type=file]), textarea, summary"))) {
        if (!visible(el) || el.closest(".sr-only")) continue;
        const input = el as HTMLInputElement;
        // a checkbox or radio inside a label is tapped through its label row
        const target = (input.type === "checkbox" || input.type === "radio") && el.closest("label") ? el.closest("label")! : el;
        const r = target.getBoundingClientRect();
        if (r.height < 47.5 || r.width < 44) out.push(`${el.tagName.toLowerCase()} "${(el.textContent || input.name || input.id || "").trim().slice(0, 30)}" ${Math.round(r.width)}×${Math.round(r.height)}`);
        if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && parseFloat(getComputedStyle(el).fontSize) < 16) out.push(`${el.tagName.toLowerCase()}#${el.id} font ${getComputedStyle(el).fontSize}`);
      }
      return out;
    });
    for (const f of found) problems.push(`${label}: ${f}`);
  }
  expect(problems, problems.join("\n")).toEqual([]);
});

for (const [w, h] of WIDTHS) {
  test(`layout holds at ${w}px wide: no sideways scrolling, nothing clipped`, async ({ browser }) => {
    test.setTimeout(300_000);
    const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 1024, isMobile: false });
    const page = waitForApp(await context.newPage());
    if (w === 390) {
      await page.goto("/sign-in");
      await page.screenshot({ path: `${shots}/${w}/sign-in.png` });
    }
    await signIn(page, "Mei");
    const problems: string[] = [];
    for (const [label, url] of await pages(page)) {
      await page.goto(url);
      await settle(page);
      await arrange(page, label);
      // the five destinations are on screen at every width (a bar at the bottom, or the rail on wide screens)
      await expect(mainNav(page)).toHaveCount(1);
      for (const name of NAV) if (!(await mainNav(page).getByRole("link", { name, exact: true }).isVisible())) problems.push(`${label}: the ${name} tab is not on screen`);
      const m = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const wide = Array.from(document.querySelectorAll("main *")).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.right > vw + 1 || r.left < -1) && !el.closest("[data-scroll-x]");
        }).slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${(el.className?.toString() ?? "").split(" ").slice(0, 2).join(".")}`);
        return { scroll: document.documentElement.scrollWidth, vw, wide };
      });
      if (m.scroll > m.vw + 1) problems.push(`${label}: page scrolls sideways (${m.scroll} > ${m.vw})`);
      if (m.wide.length) problems.push(`${label}: outside the viewport: ${m.wide.join(", ")}`);
      // the ten main screens at every width; every other screen once, at the common phone width
      if (w === 390 || ["home", "home-selected", "home-list", "collection", "collection-card", "scan", "community", "cats", "cat-profile", "log-care", "smart-log", "photos", "report", "moderation", "me"].includes(label)) {
        // what a person sees on arrival (a full-page capture would paint the fixed bottom bar across the middle)
        await page.evaluate(() => window.scrollTo(0, 0));
        // a picture taken before the photos on screen have arrived shows blank frames, which says nothing about the page
        await page.evaluate(async () => {
          const pending = [...document.images].filter((i) => i.getBoundingClientRect().top < window.innerHeight && !i.complete);
          await Promise.all(pending.map((i) => new Promise((done) => { i.addEventListener("load", done, { once: true }); i.addEventListener("error", done, { once: true }); setTimeout(done, 10_000); })));
        });
        await page.screenshot({ path: `${shots}/${w}/${label}.png` });
      }
    }
    await context.close();
    expect(problems, problems.join("\n")).toEqual([]);
  });
}

test("keyboard: skip link, visible focus and a logical first tab stop @webkit", async ({ page, browserName }) => {
  await signIn(page, "Aisha");
  await page.goto("/"); // a fresh page load, so keyboard focus starts at the top of the document
  const skip = page.getByRole("link", { name: /Skip to (main )?content/i });
  if (browserName === "webkit") {
    // Safari's default is that Tab skips links (Option+Tab, or a system setting, includes them), and this WebKit
    // build does not take the modifier from the test. So here the link is focused directly: what is checked is that
    // it is first in the document, shows a focus ring and works. The real first-Tab check runs on Chromium.
    expect(await page.evaluate(() => document.querySelector("a, button, input, select, textarea")?.textContent?.trim())).toMatch(/Skip to (main )?content/i);
    await skip.focus();
  } else {
    await page.keyboard.press("Tab");
  }
  const first = await page.evaluate(() => ({ text: document.activeElement?.textContent?.trim() ?? "", outline: getComputedStyle(document.activeElement!).outlineStyle, tag: document.activeElement?.tagName }));
  expect(first.text).toMatch(/Skip to (main )?content/i);
  expect(first.outline).not.toBe("none");
  await expect(skip).toBeInViewport(); // it is visible once focused, not hidden off-screen
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
});

test("reduced motion is respected @webkit", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = waitForApp(await context.newPage());
  await signIn(page, "Aisha");
  const moving = await page.evaluate(() => Array.from(document.querySelectorAll("*")).filter((el) => {
    const s = getComputedStyle(el);
    return (parseFloat(s.animationDuration) > 0.01 && s.animationName !== "none") || parseFloat(s.transitionDuration) > 0.01;
  }).length);
  expect(moving).toBe(0);
  await context.close();
});
