"use server";
import { z } from "zod";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { deleteObject } from "@/server/storage";
import { storedKeys, type StoredKeys } from "@/server/domain/photos";
import { asUser } from "@/web/session";

const schema = z.object({
  photoId: z.uuid().nullable(),
  /** the cat the person confirmed, or null for "none of these" */
  catId: z.uuid().nullable(),
  /** asked separately from the confirmation */
  save: z.boolean(),
  /** "I checked: no people, faces, door numbers or other identifying details" */
  reviewed: z.boolean(),
});

/**
 * The person's decision after Identify. Confirming a cat links nothing by itself — it only tells us which
 * cat they mean. Saving the photo is a separate, explicit choice; otherwise the upload is deleted now.
 */
export async function resolveIdentifyAction(input: z.input<typeof schema>): Promise<ActionResult<{ saved: boolean }>> {
  try {
    const s = schema.parse(input);
    const keys = await asUser(async (tx) => {
      await tx.exec("select api.track($1)", [s.catId ? "identify_confirmed" : "identify_none_of_these"]);
      if (!s.photoId) return { saved: false, remove: [] as string[] };
      if (s.save && s.catId) {
        if (!s.reviewed) throw new AppError("invalid", "Please confirm you've checked the photo before sharing it.");
        const n = await tx.exec(
          `update public.photos set cat_id = $2, purpose = 'gallery', visibility = 'neighbourhood', is_reference = true,
                  reviewed_by_owner = true, expires_at = null
            where id = $1 and owner_id = app.uid() and purpose = 'identify' and visibility = 'private'`,
          [s.photoId, s.catId],
        );
        if (n === 0) throw new AppError("not_found", "That upload has expired. Take the photo again if you'd like to save it.");
        await tx.exec("select api.track('identify_photo_saved')");
        return { saved: true, remove: [] as string[] };
      }
      const row = await tx.one<StoredKeys>(
        "update public.photos set visibility = 'removed' where id = $1 and owner_id = app.uid() and purpose = 'identify' and visibility = 'private' returning object_key, thumb_key, medium_key",
        [s.photoId],
      );
      return { saved: false, remove: row ? storedKeys(row) : [] };
    });
    for (const k of keys.remove) await deleteObject(k);
    return { ok: true, data: { saved: keys.saved } };
  } catch (e) {
    return fail(e);
  }
}
