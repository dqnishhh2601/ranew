// npm run capture:after -- [outDir] [width] [height]
// The whole guest game from an empty browser against a running app (BASE, default http://localhost:3000), with a
// picture at every step: entry, first encounter, the three card stages, comparison, Home, Community, Scan, Profile.
// Answers are found the way a player finds them (try, read the feedback, try again); no answer key is read here.
import { chromium, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
const [out = "docs/evidence/v3/after/390x844", w = "390", h = "844"] = process.argv.slice(2);
const base = process.env.BASE ?? "http://localhost:3000";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, reducedMotion: "reduce" });
const page = await ctx.newPage(); page.setDefaultTimeout(60000); page.setDefaultNavigationTimeout(90000);
page.on("pageerror", (e) => console.log("PAGEERROR", e.message.slice(0, 300)));
page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE", m.text().slice(0, 200)); });
let n = 0;
const shot = async (name: string, p: Page = page) => { await p.waitForLoadState("networkidle").catch(() => {}); await p.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(900); n++; const f = `${out}/${String(n).padStart(2, "0")}-${name}.png`; await p.screenshot({ path: f }); console.log("shot", f); };
const tid = (t: string) => page.getByTestId(t);

await page.goto(base + "/sign-in");
await shot("login");
await page.getByRole("button", { name: /guest/i }).click();
await page.waitForURL((u) => u.pathname === "/");
await tid("meet-invite").waitFor();
await shot("home-invite");
await tid("meet-invite").click();
await tid("identify-result").waitFor();
await shot("scan-is-this");
await tid("identify-yes").click();
await tid("scan-sighting").waitFor();
await shot("scan-save-sighting");
await tid("confirm-sighting").click();
await page.waitForURL(/\/collection\/[0-9a-f-]+\?from=stamp/);
await tid("reveal").waitFor();
await shot("met-reveal");
await page.goto(base + "/collection");
await tid("fieldbook-album").waitFor();
await shot("collection-met");
await tid("help-cat").click();

for (let task = 1; task <= 3; task++) {
  await tid("guest-task").waitFor();
  await shot(`task${task}`);
  let done = false;
  for (const id of ["a", "b", "c"]) {
    await tid(`option-${id}`).check();
    await tid("task-submit").click();
    const r = await Promise.race([
      tid("sim-review").waitFor().then(() => "ok"),
      page.locator(`[data-testid=task-feedback][data-option=${id}]`).waitFor().then(() => "wrong"),
    ]);
    if (r === "ok") { done = true; break; }
    if (task === 1 && id === "a") await shot("task1-wrong-answer");
    await page.waitForTimeout(300);
    // a wrong answer must be changed before it can be sent again
  }
  if (!done) throw new Error("no option was accepted for task " + task);
  await shot(`task${task}-simulated-review`);
  await tid("see-change").click();
  await tid("reveal").waitFor();
  await shot(`task${task}-reveal-${await tid("reveal").getAttribute("data-stage")}`);
  if (task < 3) { await tid("next-day").click(); await page.waitForTimeout(500); }
}
await tid("view-card").click();
await page.waitForURL(/\/collection\/[0-9a-f-]+$/);
await shot("card-complete");
await tid("compare-met").scrollIntoViewIfNeeded();
await tid("compare-met").click();
await shot("card-compare-earlier");
await page.goto(base + "/collection"); await shot("collection-friend");
await page.goto(base + "/"); await shot("home-continue");
await page.goto(base + "/community"); await shot("community");
await page.goto(base + "/scan"); await shot("scan-start");
await page.goto(base + "/me"); await shot("profile");
await browser.close();
console.log("WALK COMPLETE", n, "shots");
