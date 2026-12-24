// Manual-inspection helper for borderline near-duplicate pairs: one row per pair, written OUTSIDE the repository.
//   npx tsx eval/reid/tools/pair-sheet.ts <out-file.jpg> <identity/file> <identity/file> [<a> <b> ...]
import path from "node:path";
import sharp from "sharp";
import { RAW, ensure } from "../lib/common";

const [out, ...keys] = process.argv.slice(2);
if (!out || keys.length < 2 || keys.length % 2) throw new Error("usage: pair-sheet.ts <out-file.jpg> <a> <b> ...");
ensure(path.dirname(out));
const CELL = 300;
const tiles = await Promise.all(keys.map(async (k, i) => {
  const label = Buffer.from(`<svg width="${CELL}" height="18"><rect width="100%" height="100%" fill="#000"/><text x="3" y="13" font-size="13" fill="#fff" font-family="monospace">${k.replace(/\.[^.]+$/, "")}</text></svg>`);
  const img = await sharp(path.join(RAW, "images", k)).rotate().resize(CELL, CELL, { fit: "contain", background: "#222" }).composite([{ input: label, top: 0, left: 0 }]).jpeg({ quality: 72 }).toBuffer();
  return { input: img, left: (i % 2) * CELL + Math.floor(i / 2 / 4) * 0, top: Math.floor(i / 2) * CELL };
}));
await sharp({ create: { width: 2 * CELL, height: (keys.length / 2) * CELL, channels: 3, background: "#222" } }).composite(tiles).jpeg({ quality: 75 }).toFile(out);
console.log(`${out}: ${keys.length / 2} pairs`);
