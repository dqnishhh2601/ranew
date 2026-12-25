// Adds the illustrated layer to public/map/yishun.json: where tree canopies are drawn. The positions are sampled
// inside the real park and woodland shapes with a fixed seed, so the drawing is the same on every build and holds
// no information about any cat. Run by `scripts/map/build-yishun.ts`, or alone: npx tsx scripts/map/decorate.ts
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type Pt = [number, number];
const OUT = path.join(process.cwd(), "public", "map", "yishun.json");

/** The map's own compact path format: absolute M, relative l, z. */
export function parseRings(d: string): Pt[][] {
  const rings: Pt[][] = [];
  let cur: Pt[] = [];
  let x = 0, y = 0;
  for (const m of d.matchAll(/([Mlz])\s*(-?[\d.]+)?[ ,]*(-?[\d.]+)?/g)) {
    if (m[1] === "M") { cur = []; rings.push(cur); x = Number(m[2]); y = Number(m[3]); cur.push([x, y]); }
    else if (m[1] === "l") { x += Number(m[2]); y += Number(m[3]); cur.push([x, y]); }
  }
  return rings.filter((r) => r.length >= 3);
}
function inside(p: Pt, ring: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
function box(ring: Pt[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}
function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

export function decorate(geo: { width: number; height: number; layers: Record<string, string>; deco?: unknown }) {
  const rand = rng(20261225);
  const water = parseRings(geo.layers.water).map((r) => ({ r, b: box(r) }));
  const wet = (p: Pt) => water.some(({ r, b }) => p[0] >= b.x0 && p[0] <= b.x1 && p[1] >= b.y0 && p[1] <= b.y1 && inside(p, r));
  const trees: number[] = [];
  const sample = (d: string, step: number, rMin: number, rMax: number, keep: number) => {
    for (const ring of parseRings(d)) {
      const b = box(ring);
      for (let y = b.y0; y <= b.y1; y += step) {
        for (let x = b.x0 + ((Math.round(y / step) % 2) * step) / 2; x <= b.x1; x += step) {
          const p: Pt = [x + (rand() - 0.5) * step * 0.8, y + (rand() - 0.5) * step * 0.8];
          if (rand() > keep) continue;
          if (p[0] < -40 || p[1] < -40 || p[0] > geo.width + 40 || p[1] > geo.height + 40) continue;
          if (!inside(p, ring) || wet(p)) continue;
          trees.push(Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, Math.round((rMin + rand() * (rMax - rMin)) * 10) / 10);
        }
      }
    }
  };
  sample(geo.layers.wood, 17, 6.5, 10.5, 0.92);   // woodland: close canopy
  sample(geo.layers.green, 21, 5.5, 9, 0.62);     // parks: open lawn between the trees
  // far trees first, so nearer canopies overlap the ones behind them
  const order = Array.from({ length: trees.length / 3 }, (_, i) => i).sort((a, b) => trees[a * 3 + 1] - trees[b * 3 + 1]);
  geo.deco = { trees: order.flatMap((i) => [trees[i * 3], trees[i * 3 + 1], trees[i * 3 + 2]]) };
  return trees.length / 3;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const geo = JSON.parse(readFileSync(OUT, "utf8"));
  const n = decorate(geo);
  writeFileSync(OUT, JSON.stringify(geo));
  console.log(`[map] ${n} tree canopies placed; ${(JSON.stringify(geo).length / 1024).toFixed(0)} KB`);
}
