// Manual-inspection helper: writes labelled contact sheets of an identity's downloaded photographs to a
// folder OUTSIDE the repository (pass the folder as the first argument). Nothing is written to tracked files.
//   npx tsx eval/reid/tools/contact-sheet.ts <out-dir> <identity> [<identity> ...]
import { readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { RAW, ensure } from "../lib/common";

const [outDir, ...ids] = process.argv.slice(2);
if (!outDir || !ids.length) throw new Error("usage: contact-sheet.ts <out-dir> <identity> ...");
ensure(outDir);
const CELL = 196, COLS = 8;
for (const id of ids) {
  const dir = path.join(RAW, "images", id);
  const files = readdirSync(dir).sort();
  const rows = Math.ceil(files.length / COLS);
  const tiles = await Promise.all(files.map(async (f, i) => {
    const label = Buffer.from(`<svg width="${CELL}" height="18"><rect width="100%" height="100%" fill="#000"/><text x="3" y="13" font-size="13" fill="#fff" font-family="monospace">${f.replace(/^\d+_|\.[^.]+$/g, "")}</text></svg>`);
    const img = await sharp(path.join(dir, f)).rotate().resize(CELL, CELL, { fit: "contain", background: "#222" }).composite([{ input: label, top: 0, left: 0 }]).jpeg({ quality: 70 }).toBuffer();
    return { input: img, left: (i % COLS) * CELL, top: Math.floor(i / COLS) * CELL };
  }));
  await sharp({ create: { width: COLS * CELL, height: rows * CELL, channels: 3, background: "#222" } }).composite(tiles).jpeg({ quality: 72 }).toFile(path.join(outDir, `sheet-${id}.jpg`));
  console.log(`sheet-${id}.jpg (${files.length} photos)`);
}
