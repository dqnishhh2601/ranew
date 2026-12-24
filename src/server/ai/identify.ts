// Identify: photo → sanitise → local detector + image encoder → cosine similarity against confirmed reference
// photos of cats in the caller's own neighbourhood → up to three candidates. It never decides: the person
// confirms, says "none of these", or adds a new cat. The upload is private and temporary unless they choose to save it.
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { AppError } from "@/lib/errors";
import { IDENTIFY, rankCandidates, type RefMatch } from "@/lib/identify";
import { withUser } from "../db";
import { createPhoto } from "../domain/photos";
import { sanitiseImage, sharpness } from "../images";
import { deleteObject, newKey, putObject } from "../storage";
import { analyseImage, recordRun, type AiFailure } from "./worker";

export interface Box { x: number; y: number; w: number; h: number }
export interface IdentifyCandidate {
  catId: string; name: string; coat: string | null; markings: string | null; zoneName: string | null;
  portraitPhotoId: string | null; matchedPhotoId: string; band: "closer" | "possible";
}
export type IdentifyStatus = "candidates" | "no_match" | "no_references" | "no_cat" | "multiple_cats" | "unavailable";
export interface IdentifyResponse {
  status: IdentifyStatus;
  /** the private temporary upload, when one was kept */
  photoId: string | null;
  /** false when a person may be visible: the photo cannot be saved to the shared gallery */
  canSave: boolean;
  candidates: IdentifyCandidate[];
  warnings: ("blurry" | "person" | "picked_most_prominent")[];
  boxes: Box[];
  reason: AiFailure | null;
  objects: string[];
}

const BLUR_THRESHOLD = 9;
const TEMP_MINUTES = 60;

async function cropToBox(jpeg: Buffer, box: Box): Promise<Buffer> {
  const meta = await sharp(jpeg).metadata();
  const W = meta.width!, H = meta.height!;
  const pad = 0.06;
  const x = Math.max(0, box.x - box.w * pad), y = Math.max(0, box.y - box.h * pad);
  const w = Math.min(1 - x, box.w * (1 + 2 * pad)), h = Math.min(1 - y, box.h * (1 + 2 * pad));
  const region = { left: Math.floor(x * W), top: Math.floor(y * H), width: Math.max(64, Math.floor(w * W)), height: Math.max(64, Math.floor(h * H)) };
  region.width = Math.min(region.width, W - region.left);
  region.height = Math.min(region.height, H - region.top);
  if (region.width < 64 || region.height < 64) throw new AppError("invalid", "That selection is too small. Try the whole photo again.");
  return sharp(jpeg).extract(region).jpeg({ quality: 90 }).toBuffer();
}

export async function identify(token: string | null, upload: Buffer, pick: Box | null, force = false): Promise<IdentifyResponse> {
  const base: IdentifyResponse = { status: "unavailable", photoId: null, canSave: false, candidates: [], warnings: [], boxes: [], reason: null, objects: [] };

  const refCount = await withUser(token, async (tx) => {
    const me = await tx.one<{ n: string | null }>("select app.nid() as n");
    if (!me?.n) throw new AppError("auth", "Your session has ended. Sign in again.");
    const ok = await tx.one<{ ok: boolean }>("select api.rate_check('identify', 15, 600) as ok");
    if (!ok?.ok) throw new AppError("rate_limited", "That's a lot of photos in a few minutes. Try again shortly, or browse the Cats list.");
    await tx.exec("select api.track('identify_started')");
    const r = await tx.one<{ n: number }>("select count(*)::int as n from public.photos where is_reference and visibility = 'neighbourhood'");
    return r?.n ?? 0;
  });

  // validate, re-encode and strip metadata before anything else touches the image
  let img = await sanitiseImage(upload, { maxEdge: 1280 });
  if (pick) img = await sanitiseImage(await cropToBox(img.full, pick), { maxEdge: 1280 });
  const warnings: IdentifyResponse["warnings"] = [];
  if ((await sharpness(img.full)) < BLUR_THRESHOLD) warnings.push("blurry");

  const run = await analyseImage(img.full);
  if (!run.ok) {
    await withUser(token, (tx) => recordRun(tx, "identify", run));
    return { ...base, status: "unavailable", reason: run.reason, warnings };
  }
  const a = run.data;
  // `force`: the person says there is a cat even though the detector found none — compare the whole frame
  if (a.cats === 0 && !force) {
    await withUser(token, (tx) => recordRun(tx, "identify", run));
    return { ...base, status: "no_cat", warnings };
  }
  if (a.cats > 1 && !pick) {
    await withUser(token, (tx) => recordRun(tx, "identify", run));
    return { ...base, status: "multiple_cats", boxes: a.catBoxes, warnings };
  }
  if (a.cats > 1) warnings.push("picked_most_prominent");
  if (a.people > 0) warnings.push("person");
  const canSave = a.people === 0;

  // Keep a private, temporary copy only when it could be saved later. A photo that may show a person is never stored.
  let photoId: string | null = null;
  if (canSave) {
    photoId = randomUUID();
    const objectKey = newKey("p"), thumbKey = newKey("t");
    await putObject(objectKey, img.full);
    await putObject(thumbKey, img.thumb);
    try {
      await withUser(token, async (tx) => {
        await createPhoto(tx, {
          id: photoId!, catId: null, purpose: "identify", visibility: "private", isReference: false, objectKey, thumbKey,
          width: img.width, height: img.height, bytes: img.full.length, reviewedByOwner: false, expiresAt: new Date(Date.now() + TEMP_MINUTES * 60_000),
        });
        await tx.exec("select api.store_embedding($1, $2, $3)", [photoId, a.embedding.model, a.embedding.vector]);
      });
    } catch (e) {
      await deleteObject(objectKey);
      await deleteObject(thumbKey);
      throw e;
    }
  }

  return withUser(token, async (tx) => {
    await recordRun(tx, "identify", run);
    const out: IdentifyResponse = { ...base, photoId, canSave, warnings, objects: a.objects };
    if (refCount === 0) return { ...out, status: "no_references" };
    const matches = await tx.rows<{ cat_id: string; photo_id: string; similarity: number }>("select cat_id, photo_id, similarity from api.match_refs($1, $2)", [a.embedding.vector, a.embedding.model]);
    const ranked = rankCandidates(matches.map((m): RefMatch => ({ catId: m.cat_id, photoId: m.photo_id, similarity: Number(m.similarity) })), IDENTIFY);
    if (!ranked.length) {
      await tx.exec("select api.track('identify_no_match')");
      return { ...out, status: "no_match" };
    }
    const cats = await tx.rows<{ id: string; name: string; coat: string | null; markings: string | null; zone_name: string | null; portrait_photo_id: string | null }>(
      `select c.id, c.name, c.coat, c.markings, z.name as zone_name,
              coalesce(c.portrait_photo_id, (select p.id from public.photos p where p.cat_id = c.id and p.visibility = 'neighbourhood'
                                               order by p.created_at desc limit 1)) as portrait_photo_id
         from public.cats c left join public.zones z on z.id = c.zone_id where c.id = any($1) and c.state = 'active'`,
      [ranked.map((r) => r.catId)],
    );
    const byId = new Map(cats.map((c) => [c.id, c]));
    const candidates = ranked.flatMap((r): IdentifyCandidate[] => {
      const c = byId.get(r.catId);
      return c ? [{ catId: c.id, name: c.name, coat: c.coat, markings: c.markings, zoneName: c.zone_name, portraitPhotoId: c.portrait_photo_id, matchedPhotoId: r.bestPhotoId, band: r.band }] : [];
    });
    await tx.exec("select api.track($1)", [candidates.length ? "identify_candidates" : "identify_no_match"]);
    return { ...out, status: candidates.length ? "candidates" : "no_match", candidates };
  });
}
