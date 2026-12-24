// Every image that enters Ranew passes through here before storage, inference or thumbnailing:
// real type detection (not the filename or declared MIME), size and pixel limits, safe decode,
// orientation applied, then a fresh JPEG re-encode that carries no EXIF/GPS/XMP/ICC from the original.
import sharp, { type Metadata } from "sharp";
import { AppError } from "@/lib/errors";

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const ALLOWED = new Set(["jpeg", "png", "webp"]);

/** Editable crop centres, one per purpose, as fractions of the stored image. `size` is the avatar's side as a fraction of the shorter edge. */
export interface Focal {
  avatar: { x: number; y: number; size: number };
  card?: { x: number; y: number };
}

export interface SanitisedImage {
  full: Buffer;
  /** Uncropped mid-size copy for cards and profile headers on phones. */
  medium: Buffer;
  /** Small square: cut around the avatar focal point when there is one, otherwise around the most salient area. */
  thumb: Buffer;
  width: number;
  height: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function parseFocal(v: unknown): Focal | null {
  const f = v as Focal | null;
  const ok = (n: unknown, lo: number, hi: number) => typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi;
  if (!f || typeof f !== "object" || !f.avatar || !ok(f.avatar.x, 0, 1) || !ok(f.avatar.y, 0, 1) || !ok(f.avatar.size, 0.1, 1)) return null;
  const card = f.card && ok(f.card.x, 0, 1) && ok(f.card.y, 0, 1) ? { x: f.card.x, y: f.card.y } : undefined;
  return { avatar: { x: f.avatar.x, y: f.avatar.y, size: f.avatar.size }, ...(card ? { card } : {}) };
}

/** The square region an avatar focal point selects, kept inside the image. */
export function avatarBox(width: number, height: number, focal: Focal): { left: number; top: number; width: number; height: number } {
  const side = Math.max(32, Math.min(width, height, Math.round(focal.avatar.size * Math.min(width, height))));
  return {
    left: clamp(Math.round(focal.avatar.x * width - side / 2), 0, width - side),
    top: clamp(Math.round(focal.avatar.y * height - side / 2), 0, height - side),
    width: side,
    height: side,
  };
}

/** Rebuilds the small square derivative from an already-sanitised image (used when someone adjusts a crop). */
export async function makeThumb(full: Buffer, focal: Focal | null, edge = 480): Promise<Buffer> {
  const base = sharp(full, { limitInputPixels: MAX_PIXELS });
  if (focal) {
    const meta = await base.metadata();
    return base
      .extract(avatarBox(meta.width!, meta.height!, focal))
      .resize({ width: edge, height: edge, fit: "cover", withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer();
  }
  return base.resize({ width: edge, height: edge, fit: "cover", position: "attention" }).jpeg({ quality: 76, mozjpeg: true }).toBuffer();
}

export async function sanitiseImage(input: Buffer, opts: { maxEdge?: number; thumbEdge?: number; focal?: Focal | null } = {}): Promise<SanitisedImage> {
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
    const medium = await sharp(full)
      .resize({ width: 800, height: 800, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 78, mozjpeg: true })
      .toBuffer();
    const thumb = await makeThumb(full, opts.focal ?? null, opts.thumbEdge ?? 480);
    return { full, medium, thumb, width: info.width, height: info.height };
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
