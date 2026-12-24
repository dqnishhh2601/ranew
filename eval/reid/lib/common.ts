// Shared paths and small helpers for the re-identification evaluation (eval/reid).
// Everything downloaded or computed lives under .data/reid (git-ignored). Only aggregate results,
// identity ids and dataset-relative file names are written to docs/evidence/reid.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const ROOT = process.cwd();
export const DATA = path.join(ROOT, ".data", "reid");
export const RAW = path.join(DATA, "raw", "catindividualimages");
export const WORK = path.join(DATA, "work");
export const EVIDENCE = path.join(ROOT, "docs", "evidence", "reid");
export const HERE = path.join(ROOT, "eval", "reid");

export const DATASET = {
  key: "CatIndividualImages",
  kaggleRef: "timost1234/cat-individuals",
  page: "https://www.kaggle.com/datasets/timost1234/cat-individuals",
  download: "https://www.kaggle.com/api/v1/datasets/download/timost1234/cat-individuals",
  licence: "CC BY 4.0 (as declared by the uploader on the dataset page)",
  attribution: "Cat Individual Images, images collected by Tzu-Yuan Lin, published on Kaggle by KUAN-TING (timost1234), 2020, CC BY 4.0",
} as const;

export const ensure = (dir: string) => { mkdirSync(dir, { recursive: true }); return dir; };
export const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;
export const writeJson = (file: string, value: unknown, indent = 1) => { ensure(path.dirname(file)); writeFileSync(file, JSON.stringify(value, null, indent) + "\n"); };
export const has = (file: string) => existsSync(file);
export const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

/** Deterministic pseudo-random generator (mulberry32) so every sample and split can be reproduced from a seed. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** Stable 32-bit hash of a string, used to derive per-identity seeds. */
export const hash32 = (s: string) => parseInt(createHash("sha1").update(s).digest("hex").slice(0, 8), 16);

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
export const unit = (v: ArrayLike<number>) => { const n = Math.sqrt(dot(v, v)) || 1; return Array.from(v, (x) => x / n); };
export const round = (x: number, d = 4) => +x.toFixed(d);
export const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "n/a");

// ───────────── dataset source ─────────────
import type { ZipEntry } from "./remote-zip";
export interface Listing { source: string; kaggle_ref: string; fetched_at: string; archive_bytes: number; entries: ZipEntry[] }
export const LISTING = path.join(RAW, "listing.json");

/** The public download endpoint answers with a short-lived signed storage URL. No account, cookie or key is sent. */
export async function signedUrl(): Promise<string> {
  const res = await fetch(DATASET.download, { redirect: "manual", signal: AbortSignal.timeout(60_000) });
  const loc = res.headers.get("location");
  if (res.status !== 302 || !loc) throw new Error(`download endpoint answered HTTP ${res.status} without a redirect — it may now require a login`);
  return loc;
}

// ───────────── sample (written by 02-ingest) ─────────────
export interface SampleFile { name: string; file: string; bytes: number; crc32: number; sha256?: string }
export interface SampleIdentity { id: string; partition: "dev" | "final"; role: "candidate" | "unknown"; round?: 2; available: number; files: SampleFile[] }
export interface Sample { sampling: Record<string, unknown>; identities_in_archive: number; reserve_identities: string[]; identities: SampleIdentity[] }
export const SAMPLE = path.join(WORK, "sample.json");

