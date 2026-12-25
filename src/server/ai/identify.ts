// Identify: photo → sanitise → local detector + image encoder → cosine similarity against confirmed reference
// photos of cats in the caller's own neighbourhood → up to three candidates. It never decides: the person
// confirms, says "none of these", or adds a new cat. The upload is private and temporary unless they choose to save it.
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { AppError } from "@/lib/errors";
import { IDENTIFY, REFERENCES_PER_CAT, rankCandidates, similarLooking, type Ranked, type RefMatch } from "@/lib/identify";
import { withUser } from "../db";
import { createPhoto } from "../domain/photos";
import { sanitiseImage, sharpness } from "../images";
import { deleteObject, newKey, putObject } from "../storage";
import { analyseImage, recordRun, type AiFailure } from "./worker";

export interface Box { x: number; y: number; w: number; h: number }
export interface IdentifyCandidate {
  catId: string; name: string; coat: string | null; markings: string | null; zoneName: string | null;
  portraitPhotoId: string | null; matchedPhotoId: string;
  /** Always "possible". The evaluation found the stronger band wrong too often to show (3 of 9 were cats not enrolled at all). */
  band: "possible";
}
export type IdentifyStatus = "candidates" | "no_match" | "no_references" | "no_cat" | "multiple_cats" | "unavailable";
export interface IdentifyResponse {
  status: IdentifyStatus;
  /** the private temporary upload, when one was kept */
  photoId: string | null;
  /** false when a person may be visible: the photo cannot be saved to the shared gallery */
  canSave: boolean;
  candidates: IdentifyCandidate[];
  /** Only with "no_match": the nearest cats by appearance, for comparing by eye. Not matches, and never shown as such. */
  similar: IdentifyCandidate[];
  warnings: ("blurry" | "person" | "picked_most_prominent")[];
  boxes: Box[];
  reason: AiFailure | null;
  objects: string[];
  /** What ran, without anything private: no vector, no similarity, no file name, no storage key. */
  trace?: IdentifyTrace;
  /** Added by the routes for a guest: the photo was compared with the fictional demo gallery only, and not kept. */
  scope?: "demo";
}
export interface IdentifyTrace {
  /** encoder name and version; references made with any other version are never compared */
  model: string;
  /** length of the vector the encoder produced for this photo */
  dims: number;
  /** always the caller's own neighbourhood */
  scope: "own-neighbourhood";
  /** approved reference photos in that neighbourhood, and how many of them share this encoder version */
  referencesInScope: number;
  /** at most this many per cat take part (oldest first), so a much-photographed cat does not win by numbers */
  referencesPerCat: number;
  referencesCompared: number;
  catsCompared: number;
  /** detector + encoder time on the worker, and the database comparison, in milliseconds */
  inferenceMs: number;
  compareMs: number;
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

/**
 * `keep: false` runs the same pipeline without storing the photo anywhere (used for the prepared guest examples):
 * same sanitising, same detector, same encoder, same thresholds, so what a guest sees is a real result.
 * A guest's photo is never kept, whatever `keep` says: no photo row, no stored object, no embedding. The
 * re-encoded copies made here are overwritten as soon as the encoder has answered, failed or been cancelled.
 * `signal`: the caller went away. Checked before the encoder runs and before anything is compared.
 */
export async function identify(token: string | null, upload: Buffer, pick: Box | null, force = false, opts: { keep?: boolean; signal?: AbortSignal } = {}): Promise<IdentifyResponse> {
  const base: IdentifyResponse = { status: "unavailable", photoId: null, canSave: false, candidates: [], similar: [], warnings: [], boxes: [], reason: null, objects: [] };

  let ephemeral = opts.keep === false;
  const refCount = await withUser(token, async (tx) => {
    const me = await tx.one<{ n: string | null; guest: boolean }>("select app.nid() as n, app.is_guest() as guest");
    if (!me?.n) throw new AppError("auth", "Your session has ended. Sign in again.");
    if (me.guest) ephemeral = true;
    const ok = await tx.one<{ ok: boolean }>("select api.rate_check('identify', 15, 600) as ok");
    if (!ok?.ok) throw new AppError("rate_limited", "That's a lot of photos in a few minutes. Try again shortly, or browse the Cats list.");
    await tx.exec("select api.track('identify_started')");
    const r = await tx.one<{ n: number }>("select count(*)::int as n from public.photos where is_reference and visibility = 'neighbourhood'");
    return r?.n ?? 0;
  });

  // validate, re-encode and strip metadata before anything else touches the image
  let img = await sanitiseImage(upload, { maxEdge: 1280 });
  const scratch = [img];
  const warnings: IdentifyResponse["warnings"] = [];
  let run: Awaited<ReturnType<typeof analyseImage>>;
  try {
    if (pick) scratch.push((img = await sanitiseImage(await cropToBox(img.full, pick), { maxEdge: 1280 })));
    if ((await sharpness(img.full)) < BLUR_THRESHOLD) warnings.push("blurry");
    opts.signal?.throwIfAborted();
    run = await analyseImage(img.full);
  } finally {
    // nothing below needs the pixels again when the photo is not being kept
    if (ephemeral) for (const s of scratch) for (const b of [s.full, s.medium, s.thumb]) b.fill(0);
  }
  opts.signal?.throwIfAborted();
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
  const canSave = a.people === 0 && !ephemeral;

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
    // With exactly one cat found, say where it was: the screen shows that part of the person's photo beside the
    // candidates, so they compare what the matcher compared. (With a picked cat the browser already knows the box.)
    const out: IdentifyResponse = { ...base, photoId, canSave, warnings, objects: a.objects, boxes: a.cats === 1 && !pick ? a.catBoxes.slice(0, 1) : [] };
    const trace: IdentifyTrace = { model: a.embedding.model, dims: a.embedding.vector.length, scope: "own-neighbourhood", referencesInScope: refCount, referencesPerCat: REFERENCES_PER_CAT,
      referencesCompared: 0, catsCompared: 0, inferenceMs: Math.round(run.ms), compareMs: 0 };
    out.trace = trace;
    if (refCount === 0) return { ...out, status: "no_references" };
    const t0 = performance.now();
    const matches = await tx.rows<{ cat_id: string; photo_id: string; similarity: number }>("select cat_id, photo_id, similarity from api.match_refs($1, $2)", [a.embedding.vector, a.embedding.model]);
    trace.compareMs = Math.round(performance.now() - t0);
    trace.referencesCompared = matches.length;
    trace.catsCompared = new Set(matches.map((m) => m.cat_id)).size;
    const refs = matches.map((m): RefMatch => ({ catId: m.cat_id, photoId: m.photo_id, similarity: Number(m.similarity) }));
    const ranked = rankCandidates(refs, IDENTIFY);
    const nearest = ranked.length ? [] : similarLooking(refs, IDENTIFY);
    const cats = await tx.rows<{ id: string; name: string; coat: string | null; markings: string | null; zone_name: string | null; portrait_photo_id: string | null }>(
      `select c.id, c.name, c.coat, c.markings, z.name as zone_name,
              coalesce(c.portrait_photo_id, (select p.id from public.photos p where p.cat_id = c.id and p.visibility = 'neighbourhood'
                                               order by p.created_at desc limit 1)) as portrait_photo_id
         from public.cats c left join public.zones z on z.id = c.zone_id where c.id = any($1) and c.state = 'active'`,
      [[...ranked, ...nearest].map((r) => r.catId)],
    );
    const byId = new Map(cats.map((c) => [c.id, c]));
    const describe = (list: Ranked[]) => list.flatMap((r): IdentifyCandidate[] => {
      const c = byId.get(r.catId);
      return c ? [{ catId: c.id, name: c.name, coat: c.coat, markings: c.markings, zoneName: c.zone_name, portraitPhotoId: c.portrait_photo_id, matchedPhotoId: r.bestPhotoId, band: "possible" }] : [];
    });
    const candidates = describe(ranked);
    await tx.exec("select api.track($1)", [candidates.length ? "identify_candidates" : "identify_no_match"]);
    return candidates.length ? { ...out, status: "candidates", candidates } : { ...out, status: "no_match", similar: describe(nearest) };
  });
}
