// Builds the small local Yishun base map from an OpenStreetMap extract.
//   npm run map:fetch   downloads the extract with the query in assets/map/query.overpassql (one request, no key)
//   npm run map:build   turns it into public/map/yishun.json (merged, simplified vector paths in map units)
// The output holds geography only: blocks, streets, parks, water, the rail line and a few public place names.
// It contains nothing about cats. Data © OpenStreetMap contributors, ODbL — attribution is shown on the map.
import { decorate } from "./decorate";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MAP_BOUNDS, MAP_H, MAP_W, project } from "../../src/lib/map/projection";

const ROOT = process.cwd();
const RAW = path.join(ROOT, ".data", "map", "osm-raw.json");
const OUT = path.join(ROOT, "public", "map", "yishun.json");

type LL = { lat: number; lon: number };
type El = {
  type: "node" | "way" | "relation"; id: number; tags?: Record<string, string>; lat?: number; lon?: number;
  geometry?: LL[]; members?: { type: string; role: string; geometry?: LL[] }[];
};
type Pt = [number, number];

const pts = (g: LL[]): Pt[] => g.map((p) => project(p.lon, p.lat));

function simplify(line: Pt[], tol: number): Pt[] {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = line[a], [bx, by] = line[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      // a closed ring starts and ends on the same point: measure from that point instead of from a zero-length chord
      const d = len < 1e-9 ? Math.hypot(line[i][0] - ax, line[i][1] - ay) : Math.abs((line[i][0] - ax) * dy - (line[i][1] - ay) * dx) / len;
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tol && at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return line.filter((_, i) => keep[i]);
}

const area = (ring: Pt[]) => {
  let s = 0;
  for (let i = 0; i < ring.length; i++) { const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length]; s += x1 * y2 - x2 * y1; }
  return Math.abs(s) / 2;
};
const inView = (line: Pt[], pad = 40) => line.some(([x, y]) => x > -pad && x < MAP_W + pad && y > -pad && y < MAP_H + pad);
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Relative-coordinate path data keeps the file small. */
function d(line: Pt[], close: boolean): string {
  let out = `M${r1(line[0][0])} ${r1(line[0][1])}`;
  let [px, py] = [r1(line[0][0]), r1(line[0][1])];
  for (let i = 1; i < line.length; i++) {
    const x = r1(line[i][0]), y = r1(line[i][1]);
    if (x === px && y === py) continue;
    out += `l${r1(x - px)} ${r1(y - py)}`;
    px = x; py = y;
  }
  return out + (close ? "z" : "");
}

/** Joins the member ways of a multipolygon into closed rings. */
function rings(members: { role: string; geometry?: LL[] }[], role: string): Pt[][] {
  const parts = members.filter((m) => m.role === role && m.geometry?.length).map((m) => pts(m.geometry!));
  const out: Pt[][] = [];
  const same = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05;
  while (parts.length) {
    let ring = parts.shift()!;
    let grew = true;
    while (!same(ring[0], ring[ring.length - 1]) && grew) {
      grew = false;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (same(ring[ring.length - 1], p[0])) ring = ring.concat(p.slice(1));
        else if (same(ring[ring.length - 1], p[p.length - 1])) ring = ring.concat([...p].reverse().slice(1));
        else continue;
        parts.splice(i, 1); grew = true; break;
      }
    }
    out.push(ring);
  }
  return out;
}

function main() {
  if (!existsSync(RAW)) throw new Error("No extract found. Run `npm run map:fetch` first.");
  const raw = JSON.parse(readFileSync(RAW, "utf8")) as { osm3s: { timestamp_osm_base: string }; elements: El[] };
  const L: Record<string, string[]> = {
    green: [], wood: [], water: [], stream: [], building: [], minor: [], mid: [], major: [], motorway: [], rail: [],
  };
  const polys = (e: El): Pt[][] =>
    e.type === "way" && e.geometry ? [pts(e.geometry)] : e.type === "relation" && e.members ? rings(e.members, "outer") : [];
  const addFill = (layer: string, e: El, tol: number, minArea: number) => {
    for (const ring of polys(e)) {
      if (ring.length < 4 || !inView(ring) || area(ring) < minArea) continue;
      const s = simplify(ring, tol);
      if (s.length >= 4) L[layer].push(d(s, true));
    }
  };
  type Road = { name: string; cls: string; line: Pt[] };
  const roads: Road[] = [];
  const places: { t: string; x: number; y: number; kind: string; rank: number }[] = [];
  const centre = (ring: Pt[]): Pt => [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];

  for (const e of raw.elements) {
    const t = e.tags ?? {};
    if (t.landuse === "military") continue;
    if (e.type === "node") {
      if (t.railway === "station" && t.name && e.lon && e.lat) {
        const [x, y] = project(e.lon, e.lat);
        places.push({ t: `${t.name} MRT`, x: r1(x), y: r1(y), kind: "station", rank: 1 });
      }
      continue;
    }
    if (t.building) { addFill("building", e, 0.7, 24); continue; }
    if (t.natural === "water" || t.landuse === "reservoir" || t.landuse === "basin") {
      addFill("water", e, 0.6, 20);
      const big = polys(e).find((r) => area(r) > 2500);
      if (big && t.name && inView(big, 0)) { const [x, y] = centre(big); places.push({ t: t.name, x: r1(x), y: r1(y), kind: "water", rank: area(big) > 20000 ? 1 : 2 }); }
      continue;
    }
    if (t.natural === "wood" || t.natural === "scrub" || t.natural === "wetland" || t.landuse === "forest") { addFill("wood", e, 0.9, 60); continue; }
    if (t.leisure || ["grass", "recreation_ground", "meadow", "cemetery"].includes(t.landuse ?? "")) {
      addFill("green", e, 0.7, 40);
      const big = polys(e).find((r) => area(r) > 3500);
      if (big && t.name && t.leisure === "park" && !/connector|link/i.test(t.name) && inView(big, 0)) {
        const [x, y] = centre(big);
        places.push({ t: t.name.replace(/ @ .*/, ""), x: r1(x), y: r1(y), kind: "park", rank: area(big) > 9000 ? 1 : 2 });
      }
      continue;
    }
    if (t.waterway && e.geometry) {
      const line = pts(e.geometry);
      if (inView(line)) L.stream.push(d(simplify(line, 0.6), false));
      continue;
    }
    if (t.railway && e.geometry) {
      const line = pts(e.geometry);
      if (inView(line)) L.rail.push(d(simplify(line, 0.5), false));
      continue;
    }
    if (t.highway && e.geometry) {
      const line = pts(e.geometry);
      if (!inView(line)) continue;
      const cls = /^(motorway|trunk)/.test(t.highway) ? "motorway" : /^(primary|secondary)/.test(t.highway) ? "major" : /^tertiary/.test(t.highway) ? "mid" : "minor";
      L[cls].push(d(simplify(line, cls === "minor" ? 0.7 : 0.5), false));
      if (t.name && (cls === "major" || cls === "mid") && !/_link$/.test(t.highway)) roads.push({ name: t.name, cls, line });
    }
  }

  // One label per named main street: placed on its longest straight-ish stretch that lies inside the map.
  const byName = new Map<string, Road[]>();
  for (const r of roads) byName.set(r.name, [...(byName.get(r.name) ?? []), r]);
  const labels: { t: string; x: number; y: number; a: number; kind: string; rank: number }[] = [];
  for (const [name, list] of byName) {
    let total = 0, best: { len: number; x: number; y: number; a: number } | null = null;
    for (const r of list) {
      for (let i = 0; i < r.line.length - 1; i++) {
        const [x1, y1] = r.line[i], [x2, y2] = r.line[i + 1];
        const len = Math.hypot(x2 - x1, y2 - y1);
        total += len;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        if (mx < 60 || mx > MAP_W - 60 || my < 40 || my > MAP_H - 40) continue;
        if (!best || len > best.len) {
          let a = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
          if (a > 90) a -= 180;
          if (a < -90) a += 180;
          best = { len, x: mx, y: my, a };
        }
      }
    }
    if (!best || total < 120) continue;
    labels.push({ t: name, x: r1(best.x), y: r1(best.y), a: Math.round(best.a), kind: "road", rank: total > 420 && list[0].cls === "major" ? 1 : 2 });
  }
  // keep labels apart: drop a lower-ranked label that would sit on top of a kept one
  const kept: typeof labels = [];
  for (const l of [...places.map((p) => ({ ...p, a: 0 })), ...labels].sort((a, b) => a.rank - b.rank)) {
    if (kept.some((k) => Math.hypot(k.x - l.x, k.y - l.y) < (l.rank === 1 && k.rank === 1 ? 45 : 70))) continue;
    if (l.x < 30 || l.x > MAP_W - 30 || l.y < 30 || l.y > MAP_H - 30) continue;
    kept.push(l);
  }

  const out = {
    name: "Yishun",
    source: "OpenStreetMap via the Overpass API",
    attribution: "© OpenStreetMap contributors",
    licence: "ODbL 1.0 — https://www.openstreetmap.org/copyright",
    osm_base: raw.osm3s.timestamp_osm_base,
    bounds: MAP_BOUNDS,
    width: MAP_W,
    height: MAP_H,
    layers: Object.fromEntries(Object.entries(L).map(([k, v]) => [k, v.join("")])),
    labels: kept,
  };
  // tree canopies for the parks and woodland: drawn decoration placed by a fixed seed, so the file is reproducible
  const trees = decorate(out as Parameters<typeof decorate>[0]);
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(out));
  console.log(`placed ${trees} tree canopies`);
  const kb = (s: string) => Math.round(Buffer.byteLength(s) / 1024);
  console.log(`wrote public/map/yishun.json (${kb(JSON.stringify(out))} kB): ` +
    Object.entries(L).map(([k, v]) => `${k} ${v.length}`).join(", ") + `; ${kept.length} labels; OSM base ${out.osm_base}`);
}

main();
