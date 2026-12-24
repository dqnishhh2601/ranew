"use server";
import { z } from "zod";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { flagPhoto, moderatePhoto, removeOwnPhoto, setLike } from "@/server/domain/photos";
import { deleteObject } from "@/server/storage";
import { asUser } from "@/web/session";

const share = z.object({
  photoId: z.uuid(),
  caption: z.string().trim().max(140).nullable(),
  captionSource: z.enum(["manual", "ai", "ai_edited"]).nullable(),
  /** "I've checked: no people, faces, door numbers, plates, signs or anything that pinpoints a location" */
  reviewed: z.boolean(),
  /** "feed": the neighbourhood photo feed and the cat's gallery. "gallery": the cat's profile gallery only. */
  where: z.enum(["feed", "gallery"]).default("feed"),
});

/** Step 2 of sharing: the owner has reviewed the draft and publishes it to their neighbourhood's feed. */
export async function sharePhotoAction(input: z.input<typeof share>): Promise<ActionResult<{ catId: string }>> {
  try {
    const s = share.parse(input);
    if (!s.reviewed) throw new AppError("invalid", "Please confirm you've checked the photo before sharing it.");
    const catId = await asUser(async (tx) => {
      // a shared photo becomes a matching reference only when the upload check found exactly one cat (it has an embedding)
      const row = await tx.one<{ cat_id: string }>(
        `update public.photos p set visibility = 'neighbourhood', reviewed_by_owner = true, expires_at = null,
                caption = $2, caption_source = $3, purpose = $4, is_reference = api.has_embedding(p.id)
          where p.id = $1 and p.owner_id = app.uid() and p.visibility = 'private' and p.purpose = 'feed'
          returning p.cat_id`,
        [s.photoId, s.caption || null, s.caption ? s.captionSource ?? "manual" : null, s.where],
      );
      if (!row) throw new AppError("not_found", "That draft has expired. Upload the photo again.");
      // first shared photo of a cat becomes its profile picture when the sharer is allowed to set it
      await tx.exec("savepoint portrait");
      try {
        await tx.exec("update public.cats set portrait_photo_id = $2 where id = $1 and portrait_photo_id is null", [row.cat_id, s.photoId]);
      } catch {
        await tx.exec("rollback to savepoint portrait");
      }
      await tx.exec("select api.track('photo_shared')");
      if (s.caption && s.captionSource && s.captionSource !== "manual") await tx.exec("select api.track('caption_used')");
      return row.cat_id;
    });
    return { ok: true, data: { catId } };
  } catch (e) {
    return fail(e);
  }
}

/** Discard a draft, or remove a photo you shared. The files are deleted straight away. */
export async function removePhotoAction(photoId: string): Promise<ActionResult> {
  try {
    z.uuid().parse(photoId);
    const keys = await asUser((tx) => removeOwnPhoto(tx, photoId));
    for (const k of keys) await deleteObject(k);
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function likePhotoAction(photoId: string, liked: boolean): Promise<ActionResult<{ likes: number; likedByMe: boolean }>> {
  try {
    z.uuid().parse(photoId);
    const data = await asUser(async (tx) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('photo_like', 120, 600) as ok");
      if (!ok?.ok) throw new AppError("rate_limited", "Slow down a little and try again.");
      return setLike(tx, photoId, liked);
    });
    return { ok: true, data };
  } catch (e) {
    return fail(e);
  }
}

const FLAG_REASONS = ["face_or_person", "location_or_landmark", "identifier", "unsafe", "other"] as const;
export async function flagPhotoAction(photoId: string, reason: (typeof FLAG_REASONS)[number]): Promise<ActionResult> {
  try {
    z.uuid().parse(photoId);
    z.enum(FLAG_REASONS).parse(reason);
    await asUser(async (tx) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('photo_flag', 10, 3600) as ok");
      if (!ok?.ok) throw new AppError("rate_limited", "You've flagged several photos recently. A moderator will look at them.");
      await flagPhoto(tx, photoId, reason);
    });
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function moderatePhotoAction(photoId: string, action: "restore" | "remove", reason: string): Promise<ActionResult> {
  try {
    z.uuid().parse(photoId);
    const keys = await asUser((tx) => moderatePhoto(tx, photoId, action, reason));
    for (const k of keys) await deleteObject(k);
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}
