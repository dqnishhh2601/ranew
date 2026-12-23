// Every image that enters Ranew passes through here before storage, inference or thumbnailing:
// real type detection (not the filename or declared MIME), size and pixel limits, safe decode,
// orientation applied, then a fresh JPEG re-encode that carries no EXIF/GPS/XMP/ICC from the original.
import sharp, { type Metadata } from "sharp";
import { AppError } from "@/lib/errors";

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const ALLOWED = new Set(["jpeg", "png", "webp"]);

export interface SanitisedImage {
  full: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
}

export async function sanitiseImage(input: Buffer, opts: { maxEdge?: number; thumbEdge?: number } = {}): Promise<SanitisedImage> {
  if (!input.length) throw new AppError("invalid", "That file is empty.");
  if (input.length > MAX_UPLOAD_BYTES) throw new AppError("invalid", "That photo is larger than 8 MB. Try a smaller one.");
  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_PIXELS, failOn: "error" }).metadata();
  } catch {
    throw new AppError("invalid", "That file isn't a photo we can read. Use a JPEG, PNG or WebP image.");
  }
  if (!meta.format || !ALLOWED.has(meta.format)) throw new AppError("invalid", "Use a JPEG, PNG or WebP image.");
  if (!meta.width || !meta.height || meta.width < 64 || meta.height < 64) throw new AppError("invalid", "That photo is too small to use.");
  if ((meta.pages ?? 1) > 1) throw new AppError("invalid", "Animated images aren't supported.");
  try {
    // rotate() bakes in the EXIF orientation; sharp writes no input metadata unless asked to.
    const base = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: "error" }).rotate().flatten({ background: "#ffffff" });
    const { data: full, info } = await base
      .clone()
      .resize({ width: opts.maxEdge ?? 1600, height: opts.maxEdge ?? 1600, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    const thumb = await base
      .clone()
      .resize({ width: opts.thumbEdge ?? 480, height: opts.thumbEdge ?? 480, fit: "cover", position: "attention" })
      .jpeg({ quality: 76, mozjpeg: true })
      .toBuffer();
    return { full, thumb, width: info.width, height: info.height };
  } catch {
    throw new AppError("invalid", "We couldn't process that photo. Try another one.");
  }
}

/** Rough sharpness score (variance of a Laplacian) on a small greyscale copy. Low values suggest blur. */
export async function sharpness(jpeg: Buffer): Promise<number> {
  const { data } = await sharp(jpeg)
    .greyscale()
    .resize(256, 256, { fit: "inside" })
    .convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0], scale: 1, offset: 128 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  let sum = 0, sq = 0;
  for (const v of data) {
    sum += v;
    sq += v * v;
  }
  const mean = sum / data.length;
  return sq / data.length - mean * mean;
}
