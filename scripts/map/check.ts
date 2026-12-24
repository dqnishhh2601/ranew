// Release check for the map drawing: present, attributed to OpenStreetMap, small enough to ship, and geography only.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { MAP_H, MAP_W } from "../../src/lib/map/projection";

const file = path.join(process.cwd(), "public", "map", "yishun.json");
const raw = readFileSync(file);
const geo = JSON.parse(raw.toString("utf8")) as { attribution?: string; licence?: string; layers: Record<string, string>; labels: { t: string; x: number; y: number }[] };
const problems: string[] = [];
const need = ["green", "water", "building", "minor", "mid", "major", "rail"];
for (const l of need) if (!geo.layers?.[l] || geo.layers[l].length < 50) problems.push(`layer "${l}" is missing or empty`);
if (!/OpenStreetMap/.test(JSON.stringify(geo))) problems.push("no OpenStreetMap attribution in the file");
for (const want of ["Yishun MRT", "Khatib MRT", "Yishun Park", "Lower Seletar Reservoir"]) if (!geo.labels.some((l) => l.t === want)) problems.push(`label "${want}" is missing`);
for (const l of geo.labels) if (l.x < 0 || l.x > MAP_W || l.y < 0 || l.y > MAP_H) problems.push(`label "${l.t}" is outside the drawing`);
if (/Mochi|Oreo|Kopi|Ginger|Pepper|Kaya|cat_id|zone_id/i.test(raw.toString("utf8"))) problems.push("the drawing mentions cats or records; it must be geography only");
const gz = gzipSync(raw).length;
if (gz > 200_000) problems.push(`the drawing is ${Math.round(gz / 1024)} kB gzipped; the budget is 200 kB`);
if (problems.length) {
  console.error(problems.map((p) => `map: ${p}`).join("\n"));
  process.exit(1);
}
console.log(`map: ${Object.keys(geo.layers).length} layers, ${geo.labels.length} labels, ${Math.round(statSync(file).size / 1024)} kB (${Math.round(gz / 1024)} kB gzipped), attributed to OpenStreetMap`);
