// Types and helpers shared by the duplicate audit (step 3) and the session split (step 4).
import path from "node:path";
import { WORK } from "./common";

export const AUDIT = path.join(WORK, "audit.json");

export interface AuditImage {
  id: string; file: string; partition: "dev" | "final"; role: "candidate" | "unknown"; round: number;
  sha256: string; bytes: number; width: number; height: number; hasExif: boolean;
  phash: string; dhash: string; hist: number[];
}
export interface AuditPair { a: string; b: string; phash: number; dhash: number; kind: "near" | "borderline"; sameIdentity: boolean }
export interface AuditFile {
  thresholds: { near: number; borderline: number; bits: number };
  images: AuditImage[];
  failed: { id: string; file: string; error: string }[];
  exact: string[][];
  pairs: AuditPair[];
}

const pop32 = (v: number) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
/** Hamming distance between two 64-bit hashes written as 16 hex digits. */
export function hamming(a: string, b: string): number {
  return pop32((parseInt(a.slice(0, 8), 16) ^ parseInt(b.slice(0, 8), 16)) >>> 0) + pop32((parseInt(a.slice(8), 16) ^ parseInt(b.slice(8), 16)) >>> 0);
}
