// Step 3 — duplicate audit and model-independent image descriptors.
//   npx tsx eval/reid/03-audit.ts
// For every downloaded photograph: SHA-256 (exact copies), a 64-bit perceptual hash (DCT pHash) and a 64-bit
// difference hash (near duplicates), pixel size, and a coarse colour-layout descriptor used ONLY to propose
// capture sessions in step 4. No learned model is involved, so the grouping cannot favour any encoder.
// Output: .data/reid/work/audit.json
import path from "node:path";
import sharp from "sharp";
import { RAW, SAMPLE, readJson, writeJson, type Sample } from "./lib/common";
import { AUDIT, hamming, type AuditFile, type AuditImage } from "./lib/audit";

const sample = readJson<Sample>(SAMPLE);

const COS = Array.from({ length: 8 }, (_, u) => Array.from({ length: 32 }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / 64)));
/** 64 booleans → 16 hex digits (bit 0 is the least significant bit of the last digit). */
function toHex(bits: boolean[]): string {
  let out = "";
  for (let nib = 15; nib >= 0; nib--) { let v = 0; for (let k = 0; k < 4; k++) if (bits[nib * 4 + k]) v |= 1 << k; out += v.toString(16); }
  return out;
}
function pHash(grey: Uint8Array): string {
  // 32×32 greyscale → 8×8 low-frequency DCT block (DC excluded from the median) → 64 bits
  const tmp = new Float64Array(8 * 32);
  for (let u = 0; u < 8; u++) for (let y = 0; y < 32; y++) { let s = 0; for (let x = 0; x < 32; x++) s += grey[y * 32 + x] * COS[u][x]; tmp[u * 32 + y] = s; }
  const coef: number[] = [];
  for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) { let s = 0; for (let y = 0; y < 32; y++) s += tmp[u * 32 + y] * COS[v][y]; coef.push(s); }
  const med = [...coef.slice(1)].sort((a, b) => a - b)[31];
  return toHex(coef.map((c) => c > med));
}
function dHash(grey: Uint8Array): string {
  // 9×8 greyscale → is each pixel brighter than its right neighbour → 64 bits
  const bits: boolean[] = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits.push(grey[y * 9 + x] > grey[y * 9 + x + 1]);
  return toHex(bits);
}
/** 4×4×4 RGB histogram of a 48×48 copy, square-rooted and unit length, so the dot product is the Bhattacharyya coefficient. */
function colourHist(rgb: Uint8Array): number[] {
  const h = new Array<number>(64).fill(0);
  for (let i = 0; i < rgb.length; i += 3) h[(rgb[i] >> 6) * 16 + (rgb[i + 1] >> 6) * 4 + (rgb[i + 2] >> 6)]++;
  const n = rgb.length / 3;
  return h.map((c) => +Math.sqrt(c / n).toFixed(4));
}

const images: AuditImage[] = [];
const failed: { id: string; file: string; error: string }[] = [];
let n = 0;
const total = sample.identities.reduce((s, i) => s + i.files.length, 0);
for (const ident of sample.identities) {
  for (const f of ident.files) {
    const file = path.join(RAW, "images", ident.id, f.file);
    try {
      // one full decode per photograph; the three small descriptors are derived from a 128×128 copy
      const meta = await sharp(file).metadata();
      const small = await sharp(file, { failOn: "error" }).rotate().removeAlpha().resize(128, 128, { fit: "fill" }).raw().toBuffer();
      const from = () => sharp(small, { raw: { width: 128, height: 128, channels: 3 } });
      const g32 = await from().greyscale().resize(32, 32, { fit: "fill" }).raw().toBuffer();
      const g98 = await from().greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
      const c48 = await from().resize(48, 48, { fit: "fill" }).raw().toBuffer();
      images.push({ id: ident.id, file: f.file, partition: ident.partition, role: ident.role, round: ident.round ?? 1, sha256: f.sha256!, bytes: f.bytes, width: meta.width ?? 0, height: meta.height ?? 0, hasExif: !!meta.exif, phash: pHash(g32), dhash: dHash(g98), hist: colourHist(c48) });
    } catch (e) {
      failed.push({ id: ident.id, file: f.file, error: String((e as Error).message).slice(0, 120) });
    }
    if (++n % 250 === 0) console.log(`[audit] ${n}/${total}`);
  }
}

// exact copies
const bySha = new Map<string, AuditImage[]>();
for (const im of images) bySha.set(im.sha256, [...(bySha.get(im.sha256) ?? []), im]);
const exact = [...bySha.values()].filter((g) => g.length > 1).map((g) => g.map((im) => `${im.id}/${im.file}`));

// near duplicates: every pair of photographs, within and across identities
const NEAR = 8, BORDER = 14;
const pairs: AuditFile["pairs"] = [];
for (let a = 0; a < images.length; a++) {
  for (let b = a + 1; b < images.length; b++) {
    const A = images[a], B = images[b];
    if (A.sha256 === B.sha256) continue;
    const p = hamming(A.phash, B.phash), d = hamming(A.dhash, B.dhash);
    const m = Math.min(p, d);
    if (m > BORDER) continue;
    // "near" needs both hashes to agree closely, or one of them to be almost identical
    const kind = (p <= NEAR && d <= NEAR) || m <= 3 ? "near" : "borderline";
    pairs.push({ a: `${A.id}/${A.file}`, b: `${B.id}/${B.file}`, phash: p, dhash: d, kind, sameIdentity: A.id === B.id });
  }
}
const out: AuditFile = { thresholds: { near: NEAR, borderline: BORDER, bits: 64 }, images, failed, exact, pairs };
writeJson(AUDIT, out, 0);
const cross = pairs.filter((p) => !p.sameIdentity);
console.log(`[audit] ${images.length} decoded, ${failed.length} failed to decode`);
console.log(`[audit] exact-copy groups: ${exact.length}`);
console.log(`[audit] near-duplicate pairs: ${pairs.filter((p) => p.kind === "near").length} (across identities: ${cross.filter((p) => p.kind === "near").length})`);
console.log(`[audit] borderline pairs: ${pairs.filter((p) => p.kind === "borderline").length} (across identities: ${cross.filter((p) => p.kind === "borderline").length})`);
console.log(`[audit] photographs carrying EXIF: ${images.filter((i) => i.hasExif).length}`);
