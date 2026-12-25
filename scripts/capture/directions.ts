// Pictures and measurements of the three visual directions, on real rendered screens.
//   A  /lab/a   "Neighbourhood Explorer"  (prototype)
//   B  /lab/b   "Field Journal"           (prototype)
//   C  /        "Map & Collect"           (the live app)
// Usage:  npx tsx scripts/capture/directions.ts [base-url] [out-dir] [--only=a,b,c] [--roles=ben,guest]
//                                               [--sizes=390x844,1440x900] [--no-shots] [--measure]
// It drives the running dev server like a person would, as the demo caretaker Ben and as a fresh guest.
// It reads only: nothing is saved, no log is confirmed (the walk to "log a feed" stops on the Save button).
// Shots go to <out>/{a,b,c}/<viewport>/<role>-<screen>.png; --measure writes <out>/measurements.json.
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const flags = Object.fromEntries(argv.filter((a) => a.startsWith("--")).map((a) => { const [k, v = "1"] = a.slice(2).split("="); return [k, v]; }));
const [base = "http://localhost:3000", out = "docs/evidence/v3/directions"] = argv.filter((a) => !a.startsWith("--"));
const ONLY = (flags.only ?? "a,b,c").split(",") as Dir[];
const ROLES = (flags.roles ?? "ben,guest").split(",") as Role[];
const SIZES = (flags.sizes ?? "390x844,1440x900").split(",").map((s) => { const [w, h] = s.split("x").map(Number); return { name: s, width: w, height: h }; });

type Dir = "a" | "b" | "c";
type Role = "ben" | "guest";
const HOME: Record<Dir, string> = { a: "/lab/a", b: "/lab/b", c: "/" };
const MAP: Record<Dir, string> = { a: '[data-testid="yishun-map"]', b: '[data-testid="paper-map"]', c: '[data-testid="yishun-map"]' };
const log: Record<string, string> = {};

/** Hydrated, the map drawn, and every image on screen finished loading (or failed), before a picture is taken. */
async function ready(page: Page) {
  await page.waitForLoadState("domcontentloaded");
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === "1" && !document.querySelector('[role="status"][aria-label="Loading"]'), null, { timeout: 90_000 }).catch(() => {});
  if (await page.locator('[data-testid="yishun-map"], [data-testid="paper-map"]').count()) {
    await page.locator('[data-testid="map-geography"], [data-testid="paper-map-geography"]').first().waitFor({ timeout: 60_000 }).catch(() => {});
  }
  await page.evaluate(async () => {
    const wait = () => Promise.all([...document.images].filter((i) => i.getBoundingClientRect().top < window.innerHeight + 200 && !i.complete)
      .map((i) => new Promise((done) => { i.addEventListener("load", done, { once: true }); i.addEventListener("error", done, { once: true }); setTimeout(done, 20_000); })));
    await wait();
    await new Promise((r) => setTimeout(r, 250));
    await wait();
    await document.fonts.ready;
  });
  await page.waitForTimeout(450);
}
async function go(page: Page, url: string) {
  await page.goto(base + url, { timeout: 120_000 });
  await ready(page);
}
async function signIn(browser: Browser, size: (typeof SIZES)[number], role: Role): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1, hasTouch: size.width < 1024 });
  // tsx keeps function names with a helper the page does not have; give the page a harmless one
  await context.addInitScript("globalThis.__name = (f) => f;");
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  page.setDefaultNavigationTimeout(120_000);
  if (role === "guest") {
    await page.goto(base + "/sign-in");
    await page.getByRole("button", { name: "Play as guest" }).click();
    await page.waitForURL((u) => u.pathname === "/", { timeout: 120_000 });
  } else {
    await page.goto(base + "/demo-accounts");
    await page.getByRole("button", { name: /^Continue as Ben\b/ }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/demo-accounts"), { timeout: 120_000 });
  }
  await ready(page);
  return { context, page };
}
/** The first cat in Home's own order, and the viewer's most recent card (if any). Read from the lab Home. */
async function catIds(page: Page): Promise<{ first: string; met: string }> {
  await go(page, "/lab/a");
  const root = page.getByTestId("lab-a-home");
  return { first: (await root.getAttribute("data-first-cat")) ?? "", met: (await root.getAttribute("data-met-cat")) ?? "" };
}
function screens(dir: Dir, ids: { first: string; met: string }, role: Role): [string, string][] {
  const list: [string, string][] = dir === "c"
    ? [["home", "/"], ["cat", `/?cat=${ids.first}`], ["collection", "/collection"]]
    : [["home", `/lab/${dir}`], ["cat", `/lab/${dir}/cat/${ids.first}`], ["collection", `/lab/${dir}/collection`]];
  // extras, beyond the three screens of the slice: a cat the viewer has a card for, and the three stages side by side
  if (ids.met) list.push(["cat-met", dir === "c" ? `/collection/${ids.met}` : `/lab/${dir}/cat/${ids.met}`]);
  if (role === "ben") list.push(["stages", dir === "c" ? "/lab/cards" : `/lab/${dir}/stages`]);
  return list;
}

async function shots(browser: Browser) {
  for (const size of SIZES) {
    for (const role of ROLES) {
      const { context, page } = await signIn(browser, size, role);
      try {
        const ids = await catIds(page);
        for (const dir of ONLY) {
          mkdirSync(path.join(out, dir, size.name), { recursive: true });
          for (const [name, url] of screens(dir, ids, role)) {
            const key = `${dir}/${size.name}/${role}-${name}`;
            try {
              await go(page, url);
              await page.screenshot({ path: path.join(out, dir, size.name, `${role}-${name}.png`) });
              log[key] = url.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<cat>");
            } catch (e) { log[key] = `NOT CAPTURED: ${(e as Error).message.split("\n")[0].slice(0, 160)}`; }
            console.log(key, "→", log[key]);
          }
        }
      } finally { await context.close(); }
    }
  }
}

// ───────────────────────── measurements ─────────────────────────

/** (a) How much of the screen shows map that no chrome box covers. Runs in the page. */
function mapShare(mapSel: string) {
  const vw = window.innerWidth, vh = window.innerHeight;
  const map = document.querySelector(mapSel) as HTMLElement | null;
  if (!map) return null;
  const m = map.getBoundingClientRect();
  const clip = { l: Math.max(0, m.left), t: Math.max(0, m.top), r: Math.min(vw, m.right), b: Math.min(vh, m.bottom) };
  const CELL = 2, cols = Math.ceil(vw / CELL), rows = Math.ceil(vh / CELL);
  const covered = new Uint8Array(cols * rows);
  const boxes: { what: string; x: number; y: number; w: number; h: number }[] = [];
  // Map content is the drawing and the cat pins. Everything else painted over the map's box is an overlay:
  // floating panels and pills outside the map, and the map's own caption, zoom buttons and attribution.
  const isContent = (el: Element) => !!el.closest('svg[data-testid$="map-geography"], ul[aria-label="Cats on the map"], .map-label') || el.classList.contains("map-label");
  // any CSS colour (rgb, oklab, color-mix results…) → its alpha, by painting one pixel
  const cv = document.createElement("canvas"); cv.width = cv.height = 1;
  const g2 = cv.getContext("2d", { willReadFrequently: true })!;
  const alpha = (c: string) => { g2.clearRect(0, 0, 1, 1); g2.fillStyle = "#000"; g2.fillStyle = c; g2.fillRect(0, 0, 1, 1); return g2.getImageData(0, 0, 1, 1).data[3] / 255; };
  const srOnly = (el: Element | null) => { for (let a = el; a; a = a.parentElement) { const c = getComputedStyle(a); if (c.clipPath.includes("inset(50%)") || c.clip === "rect(0px, 0px, 0px, 0px)") return true; } return false; };
  const mark = (r: DOMRect, what: string) => {
    const l = Math.max(clip.l, r.left), t = Math.max(clip.t, r.top), rr = Math.min(clip.r, r.right), b = Math.min(clip.b, r.bottom);
    if (rr - l < 1 || b - t < 1) return;
    boxes.push({ what, x: Math.round(l), y: Math.round(t), w: Math.round(rr - l), h: Math.round(b - t) });
    for (let y = Math.floor(t / CELL); y < Math.ceil(b / CELL); y++) for (let x = Math.floor(l / CELL); x < Math.ceil(rr / CELL); x++) covered[y * cols + x] = 1;
  };
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    if (el === map || el.contains(map) || isContent(el)) continue;
    if (el.closest("[inert], [hidden], nextjs-portal") || srOnly(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility !== "visible" || +cs.opacity < 0.05) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right <= clip.l || r.left >= clip.r || r.bottom <= clip.t || r.top >= clip.b) continue;
    const name = (el.getAttribute("data-testid") ?? el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 28) ?? el.tagName).toString();
    // a box that paints: an opaque-enough fill, a picture, or text of its own
    if (alpha(cs.backgroundColor) >= 0.5 || el.tagName === "IMG" || (el.tagName === "svg" && !el.closest("button, a, p, h1, h2, span"))) { mark(r, name); continue; }
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType !== 3 || !n.textContent?.trim()) continue;
      const range = document.createRange(); range.selectNodeContents(n);
      for (const tr of Array.from(range.getClientRects())) mark(tr, `text: ${n.textContent.trim().slice(0, 28)}`);
    }
  }
  let mapCells = 0, free = 0, freeCols = 0;
  const colFree = new Uint32Array(cols), colMap = new Uint32Array(cols);
  for (let y = Math.floor(clip.t / CELL); y < Math.ceil(clip.b / CELL); y++) for (let x = Math.floor(clip.l / CELL); x < Math.ceil(clip.r / CELL); x++) {
    mapCells++; colMap[x]++;
    if (!covered[y * cols + x]) { free++; colFree[x]++; }
  }
  // a column of the screen "shows the map" when at least half of the screen's height in that column is uncovered map
  for (let x = 0; x < cols; x++) if (colFree[x] * CELL >= vh / 2) freeCols++;
  const screen = cols * rows;
  // translucent washes over the map (not counted as covering it, reported separately)
  const washes = Array.from(document.querySelectorAll("body *")).filter((el) => {
    if (el === map || el.contains(map) || isContent(el)) return false;
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    return cs.backgroundImage.includes("gradient") && r.width * r.height > 2000 && r.bottom > clip.t && r.top < clip.b && r.right > clip.l && r.left < clip.r;
  }).map((el) => { const r = el.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)} at ${Math.round(r.left)},${Math.round(r.top)}`; });
  return {
    viewport: `${vw}x${vh}`,
    mapBox: { x: Math.round(m.left), y: Math.round(m.top), w: Math.round(m.width), h: Math.round(m.height) },
    mapBoxShareOfViewport: +(mapCells / screen * 100).toFixed(1),
    unobscuredShareOfViewport: +(free / screen * 100).toFixed(1),
    unobscuredShareOfMapBox: +(free / Math.max(1, mapCells) * 100).toFixed(1),
    mapBoxShareOfWidth: +((clip.r - clip.l) / vw * 100).toFixed(1),
    columnsHalfHeightFreeShareOfWidth: +(freeCols / cols * 100).toFixed(1),
    overlays: boxes.filter((b) => b.w * b.h >= 900).sort((p, q) => q.w * q.h - p.w * p.h).slice(0, 14),
    translucentWashes: washes,
  };
}

/** (b) and (c): every control on the first screen, where it is, how big, and where it leads. Runs in the page. */
function controls() {
  const vw = window.innerWidth, vh = window.innerHeight;
  const outList: { label: string; href: string | null; x: number; y: number; w: number; h: number; cy: number; lower60: boolean; small: boolean }[] = [];
  for (const el of Array.from(document.querySelectorAll("a[href], button"))) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility !== "visible" || (el as HTMLButtonElement).disabled) continue;
    if (el.closest('[aria-hidden="true"], [inert]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) continue;
    const label = (el.getAttribute("aria-label") ?? el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    const cy = r.top + r.height / 2;
    outList.push({ label, href: el.getAttribute("href"), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), cy: Math.round(cy), lower60: cy >= vh * 0.4, small: r.width < 47.5 || r.height < 47.5 });
  }
  return { viewport: `${vw}x${vh}`, lowerBandStartsAtY: Math.round(vh * 0.4), controls: outList };
}

/** (f) Contrast of every piece of text against the solid fill behind it. Runs in the page. */
function contrast(mapSel: string | null) {
  type RGBA = [number, number, number, number];
  // any CSS colour (rgb, oklab, color-mix results…) → sRGB with alpha, by painting one pixel
  const cv = document.createElement("canvas"); cv.width = cv.height = 1;
  const g2 = cv.getContext("2d", { willReadFrequently: true })!;
  const memo = new Map<string, RGBA>();
  const parse = (c: string): RGBA => {
    const hit = memo.get(c); if (hit) return hit;
    g2.clearRect(0, 0, 1, 1); g2.fillStyle = "#000"; g2.fillStyle = c; g2.fillRect(0, 0, 1, 1);
    const d = g2.getImageData(0, 0, 1, 1).data; const v: RGBA = [d[0], d[1], d[2], d[3] / 255]; memo.set(c, v); return v;
  };
  const STOP = /(?:rgba?|hsla?|oklab|oklch|lab|lch|color)\([^()]*\)|#[0-9a-fA-F]{3,8}\b/g;
  const over = (top: RGBA, under: RGBA): RGBA => { const a = top[3] + under[3] * (1 - top[3]); return a === 0 ? [0, 0, 0, 0] : [(top[0] * top[3] + under[0] * under[3] * (1 - top[3])) / a, (top[1] * top[3] + under[1] * under[3] * (1 - top[3])) / a, (top[2] * top[3] + under[2] * under[3] * (1 - top[3])) / a, a]; };
  const lum = (c: RGBA) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const hex = (c: RGBA) => "#" + [c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const map = mapSel ? document.querySelector(mapSel) : null;
  const mapRect = map?.getBoundingClientRect();
  const rows: { text: string; fg: string; bg: string; ratio: number; px: number; weight: number; bold: boolean; large: boolean; need: number; pass: boolean }[] = [];
  const skipped: { text: string; why: string }[] = [];
  const seen = new Set<string>();
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    if (el.closest("script, style, noscript, [hidden], nextjs-portal")) continue;
    const text = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join(" ").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (cs.display === "none" || cs.visibility !== "visible" || r.width < 2 || r.height < 2) continue;
    if (cs.clipPath.includes("inset(50%)") || cs.clip === "rect(0px, 0px, 0px, 0px)" || (r.width <= 1.5 && r.height <= 1.5) || el.closest(".sr-only")) continue; // screen-reader-only text
    if (el.closest('[aria-hidden="true"]') && el.closest("svg")) { skipped.push({ text: text.slice(0, 40), why: "decorative lettering inside artwork" }); continue; }
    const fg0 = parse(el.closest("svg") && el.tagName.toLowerCase() === "text" ? cs.fill : cs.color);
    const stops: RGBA[] = [];
    let bg: RGBA = [0, 0, 0, 0];
    let why = "";
    let approx = false;
    for (let a: Element | null = el; a; a = a.parentElement) {
      const acs = getComputedStyle(a);
      if (acs.backgroundImage !== "none" && bg[3] < 0.999) {
        if (!acs.backgroundImage.includes("gradient")) { why = "over an image"; break; }
        for (const st of acs.backgroundImage.match(STOP) ?? []) stops.push(parse(st)); // a gradient: every colour stop is tried below
      }
      if (map && mapRect && a.contains(map) && a !== el && bg[3] < 0.999 && r.right > mapRect.left && r.left < mapRect.right && r.bottom > mapRect.top && r.top < mapRect.bottom) {
        // Text on a nearly opaque pill over the map: finish the fill with the map's own ground colour. Text straight on the drawing cannot be computed.
        if (bg[3] >= 0.85) { bg = over(bg, parse(getComputedStyle(map).backgroundColor)); approx = true; } else why = "over the map drawing";
        break;
      }
      bg = over(bg, parse(acs.backgroundColor));
      if (bg[3] >= 0.999) break;
    }
    if (!why && bg[3] < 0.999) bg = over(bg, parse(getComputedStyle(document.documentElement).backgroundColor));
    if (why || bg[3] < 0.999) { skipped.push({ text: text.slice(0, 40), why: why || "no solid fill found" }); continue; }
    // the plain fill, and (for a gradient or texture) each of its colour stops laid over that fill: the worst one counts
    let ratio = Infinity, fg = fg0, worst = bg;
    for (const cand of [bg, ...stops.map((st) => over(st, bg))]) {
      const f = over(fg0, cand);
      const l1 = lum(f), l2 = lum(cand);
      const q = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      if (q < ratio) { ratio = q; fg = f; worst = cand; }
    }
    bg = worst;
    ratio = +ratio.toFixed(2);
    if (stops.length) approx = true;
    const px = parseFloat(cs.fontSize), weight = +cs.fontWeight, bold = weight >= 700;
    const large = px >= 24 || (px >= 18.66 && bold);
    const key = `${hex(fg)}|${hex(bg)}|${large}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ text: text.slice(0, 40) + (stops.length ? " [worst gradient or texture stop]" : approx ? " [pill over map]" : ""), fg: hex(fg), bg: hex(bg), ratio, px, weight, bold, large, need: large ? 3 : 4.5, pass: ratio >= (large ? 3 : 4.5) });
  }
  rows.sort((p, q) => p.ratio - q.ratio);
  return { lowest: rows.slice(0, 6), failing: rows.filter((x) => !x.pass), pairs: rows.length, notComputed: skipped.slice(0, 30), notComputedCount: skipped.length };
}

/** (g) Bytes over the wire and DOM size for one Home screen, in a context with an empty cache. */
async function loadCost(browser: Browser, size: (typeof SIZES)[number], dir: Dir) {
  const { context, page } = await signIn(browser, size, "ben");
  try {
    await go(page, "/me"); // leave Home so that the measured navigation is a full document load
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.clearBrowserCache");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    const kind = new Map<string, { type: string; url: string }>();
    const bytes: Record<string, number> = {};
    let total = 0, requests = 0;
    cdp.on("Network.requestWillBeSent", (e) => { kind.set(e.requestId, { type: e.type ?? "Other", url: e.request.url }); });
    cdp.on("Network.loadingFinished", (e) => {
      const k = kind.get(e.requestId);
      if (!k || k.url.startsWith("data:")) return;
      const u = new URL(k.url);
      const group = u.pathname.startsWith("/api/media") ? "photos" : u.pathname.startsWith("/map/") ? "map data" : k.type === "Script" ? "script (dev build)" : k.type === "Stylesheet" ? "styles" : k.type === "Font" ? "fonts" : k.type === "Document" ? "document" : k.type === "Fetch" || k.type === "XHR" ? "fetch" : "other";
      bytes[group] = (bytes[group] ?? 0) + e.encodedDataLength;
      total += e.encodedDataLength; requests++;
    });
    const t0 = Date.now();
    await go(page, HOME[dir]);
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const dom = await page.evaluate(() => ({ nodes: document.getElementsByTagName("*").length, svgNodes: document.querySelectorAll("svg, svg *").length, images: document.images.length }));
    return { dir, viewport: size.name, transferredBytes: total, requests, byKind: bytes, domNodes: dom.nodes, svgNodes: dom.svgNodes, images: dom.images, wallMs: Date.now() - t0 };
  } finally { await context.close(); }
}

/** (d) How different the three stages look: mean absolute difference in lightness between the stage pictures. */
async function stageDiff(page: Page, dir: Dir) {
  await go(page, dir === "c" ? "/lab/cards" : `/lab/${dir}/stages`);
  const pics: Record<string, string> = {};
  for (const s of ["met", "helping", "friend"]) {
    let el = page.locator(`[data-stage-large="${s}"]`).first();
    if (dir === "c") {
      // the live sample sheet also has a row of tray-sized cards; compare the full-sized ones
      const all = page.locator(`[data-testid="fieldbook-card"][data-stage="${s}"]`);
      el = all.first();
      for (let i = 0, n = await all.count(); i < n; i++) { if (((await all.nth(i).boundingBox())?.width ?? 0) > 150) { el = all.nth(i); break; } }
    }
    await el.scrollIntoViewIfNeeded();
    pics[s] = (await el.screenshot()).toString("base64");
  }
  return page.evaluate(async (p) => {
    const load = (b64: string) => new Promise<HTMLImageElement>((res) => { const i = new Image(); i.onload = () => res(i); i.src = "data:image/png;base64," + b64; });
    const imgs = { met: await load(p.met), helping: await load(p.helping), friend: await load(p.friend) };
    const grey = (img: HTMLImageElement, w: number) => {
      const h = Math.round(w * img.naturalHeight / img.naturalWidth);
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const g = c.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data; const o = new Float32Array(w * h);
      for (let i = 0; i < o.length; i++) o[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
      return o;
    };
    const diff = (x: Float32Array, y: Float32Array) => { let sum = 0, changed = 0; const n = Math.min(x.length, y.length); for (let i = 0; i < n; i++) { const d = Math.abs(x[i] - y[i]); sum += d; if (d > 32) changed++; } return { meanLightnessDiffPct: +(sum / n / 255 * 100).toFixed(1), pixelsChangedPct: +(changed / n * 100).toFixed(1) }; };
    const at = (w: number) => { const m = grey(imgs.met, w), h = grey(imgs.helping, w), f = grey(imgs.friend, w); return { metVsHelping: diff(m, h), helpingVsFriend: diff(h, f), metVsFriend: diff(m, f) }; };
    return { size: `${imgs.met.naturalWidth}x${imgs.met.naturalHeight}`, greyscaleAt240: at(240), greyscaleAt64: at(64) };
  }, pics);
}

/** (e) Walk from Home to the point where a feed can be confirmed; count the taps. The last tap (Save) is not made. */
async function tapsToLog(page: Page, dir: Dir) {
  const steps: { tap: string; inViewBeforeTap: boolean }[] = [];
  const tap = async (what: string, sel: string) => {
    const el = page.locator(sel).first();
    await el.waitFor({ timeout: 60_000 });
    const vh = page.viewportSize()!.height;
    const box = await el.boundingBox();
    steps.push({ tap: what, inViewBeforeTap: !!box && box.y >= 0 && box.y + box.height <= vh });
    await el.click();
    await page.waitForTimeout(500);
  };
  await go(page, HOME[dir]);
  if (dir === "b") {
    await tap("a cat's pin on the foldout map", '[data-testid^="paper-pin-"]');
    await tap("the cat's print (opens its page)", '[data-testid="lab-open-cat"]');
    await page.waitForURL(/\/lab\/b\/cat\//, { timeout: 120_000 }); await ready(page);
    await tap("Log a feed", '[data-testid="quick-feed"]');
  } else if (dir === "a") {
    await tap("a cat's pin on the map", '[data-testid^="marker-"]');
    await tap("the cat's panel (opens its page)", '[data-testid="lab-open-cat"]');
    await page.waitForURL(/\/lab\/a\/cat\//, { timeout: 120_000 }); await ready(page);
    await tap("Feed", '[data-testid="quick-feed"]');
  } else {
    await tap("a cat's pin on the map", '[data-testid^="marker-"]');
    await tap("Feed", '[data-testid="cat-sheet"] button:has-text("Feed")');
  }
  const save = page.getByTestId("quick-save");
  await save.waitFor({ timeout: 30_000 });
  const box = await save.boundingBox();
  steps.push({ tap: `${(await save.textContent())?.trim()} (not pressed by this script)`, inViewBeforeTap: !!box && box.y >= 0 && box.y + box.height <= page.viewportSize()!.height });
  return { taps: steps.length, pageLoads: dir === "c" ? 0 : 1, steps };
}

/** (b) One tap on the Scan and Collection controls that Home shows; where each lands. */
async function reach(page: Page, dir: Dir) {
  const res: Record<string, unknown> = {};
  for (const [name, re] of [["scan", /\/scan(\?|$)/], ["collection", /\/collection(\?|$|\/)/]] as const) {
    await go(page, HOME[dir]);
    const vp = page.viewportSize()!;
    const links = page.locator("a[href]");
    const found: { label: string; x: number; y: number; w: number; h: number }[] = [];
    for (let i = 0, n = await links.count(); i < n; i++) {
      const l = links.nth(i);
      const href = (await l.getAttribute("href")) ?? "";
      if (!re.test(href) || !(await l.isVisible())) continue;
      const b = await l.boundingBox();
      if (!b || b.y + b.height > vp.height || b.y < 0 || b.x < 0 || b.x + b.width > vp.width) continue;
      found.push({ label: `${((await l.getAttribute("aria-label")) ?? (await l.textContent()) ?? "").replace(/\s+/g, " ").trim().slice(0, 50)} → ${href.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<cat>")}`, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) });
    }
    res[name] = { visibleWithoutScrolling: found.length, where: found };
  }
  return res;
}

async function measure(browser: Browser) {
  const result: Record<string, unknown> = { measuredAt: new Date().toISOString(), base: new URL(base).host, mode: "next dev (unminified development build)", role: "demo caretaker Ben unless stated" };
  for (const size of SIZES) {
    const { context, page } = await signIn(browser, size, "ben");
    const ids = await catIds(page);
    for (const dir of ONLY) {
      const key = `${dir}@${size.name}`;
      const r: Record<string, unknown> = {};
      const step = async (name: string, fn: () => Promise<unknown>) => { try { r[name] = await fn(); } catch (e) { r[name] = { error: (e as Error).message.split("\n")[0].slice(0, 200) }; } console.log(key, name, "done"); };
      await step("a_mapShare", async () => { await go(page, HOME[dir]); return page.evaluate(mapShare, MAP[dir]); });
      await step("bc_controlsOnHome", async () => { await go(page, HOME[dir]); return page.evaluate(controls); });
      await step("b_reach", () => reach(page, dir));
      await step("f_contrast_home", async () => { await go(page, HOME[dir]); return page.evaluate(contrast, MAP[dir]); });
      await step("f_contrast_cat", async () => { await go(page, dir === "c" ? `/?cat=${ids.first}` : `/lab/${dir}/cat/${ids.first}`); return page.evaluate(contrast, dir === "c" ? MAP.c : null); });
      await step("f_contrast_collection", async () => { await go(page, dir === "c" ? "/collection" : `/lab/${dir}/collection`); return page.evaluate(contrast, null); });
      if (size.width < 1024) await step("e_tapsToLogFeed", () => tapsToLog(page, dir));
      else await step("d_stageDifference", () => stageDiff(page, dir)); // on the wide screen, where all three directions draw the stages at a similar size
      result[key] = r;
    }
    await context.close();
    for (const dir of ONLY) {
      try { (result[`${dir}@${size.name}`] as Record<string, unknown>).g_loadCost = await loadCost(browser, size, dir); } catch (e) { (result[`${dir}@${size.name}`] as Record<string, unknown>).g_loadCost = { error: (e as Error).message.split("\n")[0] }; }
      console.log(`${dir}@${size.name}`, "g_loadCost done");
    }
  }
  // guest: the map share and the first-screen controls differ a little (the sample invitation replaces the tray)
  const g = await signIn(browser, SIZES[0], "guest");
  for (const dir of ONLY) {
    try { await go(g.page, HOME[dir]); result[`${dir}@${SIZES[0].name}@guest`] = { a_mapShare: await g.page.evaluate(mapShare, MAP[dir]) }; } catch (e) { result[`${dir}@${SIZES[0].name}@guest`] = { error: (e as Error).message.split("\n")[0] }; }
  }
  await g.context.close();
  const file = path.join(out, "measurements.json");
  const earlier = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  writeFileSync(file, JSON.stringify({ ...earlier, ...result }, null, 2));
  console.log("measurements →", path.join(out, "measurements.json"));
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  if (!flags["no-shots"]) {
    await shots(browser);
    const health = await (await fetch(base + "/api/health")).json().catch(() => ({}));
    // a partial run (--only, --roles, --sizes) adds to the record of earlier runs instead of replacing it
    const file = path.join(out, "capture.json");
    const earlier = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")).shots ?? {}) : {};
    writeFileSync(file, JSON.stringify({ capturedAt: new Date().toISOString(), base: new URL(base).host, build: health.build ?? null, shots: { ...earlier, ...log } }, null, 2));
    const missed = Object.entries(log).filter(([, v]) => v.startsWith("NOT CAPTURED"));
    console.log(`${Object.keys(log).length - missed.length} captured, ${missed.length} not captured`);
  }
  if (flags.measure) await measure(browser);
} finally { await browser.close(); }
