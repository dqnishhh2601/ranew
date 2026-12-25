// Holdout step 2 — duplicate audit of the fresh holdout photographs (no learned model involved).
//   npx tsx eval/reid/v2/h02-audit.ts
// Same descriptors and thresholds as eval/reid/03-audit.ts (SHA-256, 64-bit pHash and dHash, coarse colour layout),
// compared (a) between every pair of holdout photographs and (b) between every holdout photograph and every
// photograph of the first evaluation (development pool), so that a holdout photograph cannot be a copy of
// something the configuration was developed on.
// Output: .data/reid/work/v2/holdout-audit.json, docs/evidence/reid-v2/holdout-duplicate-audit.json (counts and file names)
import path from "node:path";
import sharp from "sharp";
import { RAW, readJson, writeJson } from "../lib/common";
import { AUDIT, hamming, type AuditFile, type AuditImage } from "../lib/audit";
import { HOLDOUT_AUDIT, HOLDOUT_SAMPLE, V2EVID } from "./lib/paths";

interface HSample { identities: { id: string; role: "candidate" | "unknown"; files: { file: string; bytes: number; sha256: string }[] }[] }
const sample = readJson<HSample>(HOLDOUT_SAMPLE);

const COS = Array.from({ length: 8 }, (_, u) => Array.from({ length: 32 }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / 64)));
function toHex(bits: boolean[]): string { let out = ""; for (let nib = 15; nib >= 0; nib--) { let v = 0; for (let k = 0; k < 4; k++) if (bits[nib * 4 + k]) v |= 1 << k; out += v.toString(16); } return out; }
function pHash(grey: Uint8Array): string {
  const tmp = new Float64Array(8 * 32);
  for (let u = 0; u < 8; u++) for (let y = 0; y < 32; y++) { let s = 0; for (let x = 0; x < 32; x++) s += grey[y * 32 + x] * COS[u][x]; tmp[u * 32 + y] = s; }
  const coef: number[] = [];
  for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) { let s = 0; for (let y = 0; y < 32; y++) s += tmp[u * 32 + y] * COS[v][y]; coef.push(s); }
  const med = [...coef.slice(1)].sort((a, b) => a - b)[31];
  return toHex(coef.map((c) => c > med));
}
function dHash(grey: Uint8Array): string { const bits: boolean[] = []; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits.push(grey[y * 9 + x] > grey[y * 9 + x + 1]); return toHex(bits); }
function colourHist(rgb: Uint8Array): number[] { const h = new Array<number>(64).fill(0); for (let i = 0; i < rgb.length; i += 3) h[(rgb[i] >> 6) * 16 + (rgb[i + 1] >> 6) * 4 + (rgb[i + 2] >> 6)]++; const n = rgb.length / 3; return h.map((c) => +Math.sqrt(c / n).toFixed(4)); }

type HImage = Omit<AuditImage, "partition" | "round"> & { partition: "holdout"; round: 0 };
const images: HImage[] = [];
const failed: { id: string; file: string; error: string }[] = [];
let n = 0;
for (const ident of sample.identities) for (const f of ident.files) {
  const file = path.join(RAW, "images", ident.id, f.file);
  try {
    const meta = await sharp(file).metadata();
    const small = await sharp(file, { failOn: "error" }).rotate().removeAlpha().resize(128, 128, { fit: "fill" }).raw().toBuffer();
    const from = () => sharp(small, { raw: { width: 128, height: 128, channels: 3 } });
    const g32 = await from().greyscale().resize(32, 32, { fit: "fill" }).raw().toBuffer();
    const g98 = await from().greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
    const c48 = await from().resize(48, 48, { fit: "fill" }).raw().toBuffer();
    images.push({ id: ident.id, file: f.file, partition: "holdout", role: ident.role, round: 0, sha256: f.sha256, bytes: f.bytes, width: meta.width ?? 0, height: meta.height ?? 0, hasExif: !!meta.exif, phash: pHash(g32), dhash: dHash(g98), hist: colourHist(c48) });
  } catch (e) { failed.push({ id: ident.id, file: f.file, error: String((e as Error).message).slice(0, 120) }); }
  if (++n % 250 === 0) console.log(`[holdout-audit] ${n}`);
}
const bySha = new Map<string, HImage[]>();
for (const im of images) bySha.set(im.sha256, [...(bySha.get(im.sha256) ?? []), im]);
const exact = [...bySha.values()].filter((g) => g.length > 1).map((g) => g.map((im) => `${im.id}/${im.file}`));

const NEAR = 8, BORDER = 14;
const kindOf = (p: number, d: number) => ((p <= NEAR && d <= NEAR) || Math.min(p, d) <= 3 ? "near" : "borderline") as "near" | "borderline";
const pairs: AuditFile["pairs"] = [];
for (let a = 0; a < images.length; a++) for (let b = a + 1; b < images.length; b++) {
  const A = images[a], B = images[b];
  if (A.sha256 === B.sha256) continue;
  const p = hamming(A.phash, B.phash), d = hamming(A.dhash, B.dhash);
  if (Math.min(p, d) > BORDER) continue;
  pairs.push({ a: `${A.id}/${A.file}`, b: `${B.id}/${B.file}`, phash: p, dhash: d, kind: kindOf(p, d), sameIdentity: A.id === B.id });
}
// against the first evaluation's photographs (development pool)
const old = readJson<AuditFile>(AUDIT);
const oldSha = new Map(old.images.map((im) => [im.sha256, `${im.id}/${im.file}`]));
const crossExact = images.filter((im) => oldSha.has(im.sha256)).map((im) => [`${im.id}/${im.file}`, oldSha.get(im.sha256)!]);
const crossPairs: { holdout: string; development: string; phash: number; dhash: number; kind: "near" | "borderline" }[] = [];
for (const A of images) for (const B of old.images) {
  const p = hamming(A.phash, B.phash), d = hamming(A.dhash, B.dhash);
  if (Math.min(p, d) > BORDER) continue;
  crossPairs.push({ holdout: `${A.id}/${A.file}`, development: `${B.id}/${B.file}`, phash: p, dhash: d, kind: kindOf(p, d) });
}
writeJson(HOLDOUT_AUDIT, { thresholds: { near: NEAR, borderline: BORDER, bits: 64 }, images, failed, exact, pairs, crossExact, crossPairs }, 0);
const cross = pairs.filter((p) => !p.sameIdentity);
const summary = {
  generated_at: new Date().toISOString(),
  photographs_decoded: images.length, failed_to_decode: failed,
  photographs_with_exif: images.filter((i) => i.hasExif).length,
  within_holdout: {
    exact_copy_groups: exact,
    near_duplicate_pairs: pairs.filter((p) => p.kind === "near").length,
    near_duplicate_pairs_across_identities: cross.filter((p) => p.kind === "near"),
    borderline_pairs: pairs.filter((p) => p.kind === "borderline").length,
    borderline_pairs_across_identities: cross.filter((p) => p.kind === "borderline").length,
  },
  against_development_pool: {
    development_photographs_compared: old.images.length,
    byte_identical: crossExact,
    near_duplicate_pairs: crossPairs.filter((p) => p.kind === "near"),
    borderline_pairs: crossPairs.filter((p) => p.kind === "borderline").length,
  },
  thresholds: "near: pHash and dHash both within 8 of 64 bits, or either within 3; borderline: either within 14",
};
writeJson(path.join(V2EVID, "holdout-duplicate-audit.json"), summary, 1);
console.log(JSON.stringify({ decoded: images.length, failed: failed.length, exact: exact.length, near: summary.within_holdout.near_duplicate_pairs, nearAcross: summary.within_holdout.near_duplicate_pairs_across_identities, borderline: summary.within_holdout.borderline_pairs, borderAcross: summary.within_holdout.borderline_pairs_across_identities, crossExact, crossNear: summary.against_development_pool.near_duplicate_pairs, crossBorder: summary.against_development_pool.borderline_pairs, exif: summary.photographs_with_exif }, null, 1));
