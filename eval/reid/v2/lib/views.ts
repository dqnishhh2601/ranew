// Input views of one prepared photograph, as plain sharp operations the app could run unchanged.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { WORK } from "../../lib/common";
import { V2WORK } from "./paths";
import type { Pool } from "./lock";

export type View2 = "crop" | "full" | "pad" | "squash" | "flip" | "face";
/** ImageNet mean colour: it becomes (about) zero after the encoder's normalisation, i.e. "nothing here". */
export const NEUTRAL = { r: 124, g: 116, b: 104 };

/** Whole crop letterboxed into the 224 square the encoder really sees (it centre-crops 224 out of 256). */
export async function padToSquare(jpeg: Buffer): Promise<Buffer> {
  return sharp(jpeg).resize(224, 224, { fit: "contain", background: NEUTRAL, kernel: "cubic" }).extend({ top: 16, bottom: 16, left: 16, right: 16, background: NEUTRAL }).jpeg({ quality: 92 }).toBuffer();
}
/** Whole crop squeezed into the 224 square without keeping its aspect ratio. */
export async function squashToSquare(jpeg: Buffer): Promise<Buffer> {
  return sharp(jpeg).resize(224, 224, { fit: "fill", kernel: "cubic" }).extend({ top: 16, bottom: 16, left: 16, right: 16, background: NEUTRAL }).jpeg({ quality: 92 }).toBuffer();
}

export const prepDir = (p: Pool) => path.join(WORK, "prep", p);
export const facePath = (p: Pool, key: string) => path.join(V2WORK, "face", p, `${key}.face.jpg`);
/** The JPEG the app embeds today: the detector's cat crop, or the whole frame when no cat was found. */
export function appInput(p: Pool, key: string, usedCrop: boolean): Buffer {
  return readFileSync(path.join(prepDir(p), `${key}.${usedCrop ? "crop" : "full"}.jpg`));
}
export async function viewInput(p: Pool, key: string, usedCrop: boolean, view: View2): Promise<Buffer | null> {
  if (view === "full") return readFileSync(path.join(prepDir(p), `${key}.full.jpg`));
  const crop = appInput(p, key, usedCrop);
  if (view === "crop") return crop;
  if (view === "pad") return padToSquare(crop);
  if (view === "squash") return squashToSquare(crop);
  if (view === "flip") return sharp(crop).flop().jpeg({ quality: 92 }).toBuffer();
  // face: only where the cat-face cascade found one (b1-face.py); otherwise there is no face view for this photograph
  return existsSync(facePath(p, key)) ? padToSquare(readFileSync(facePath(p, key))) : null;
}
