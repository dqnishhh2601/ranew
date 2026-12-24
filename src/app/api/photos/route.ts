import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { analyseImage, recordRun } from "@/server/ai/worker";
import { createPhoto } from "@/server/domain/photos";
import { MAX_UPLOAD_BYTES, sanitiseImage } from "@/server/images";
import { deleteObject, newKey, putObject } from "@/server/storage";
import { assertSameOrigin, errorResponse, json } from "@/web/api";
import { asUser } from "@/web/session";

export const dynamic = "force-dynamic";

/**
 * Step 1 of sharing a photo: upload, sanitise and check. The result is a PRIVATE draft that expires in an hour;
 * nothing is visible to neighbours until the owner reviews it and chooses Share (see sharePhotoAction).
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    await asUser(async () => undefined); // caretakers only, decided before the upload is even read
    const form = await req.formData().catch(() => null);
    const file = form?.get("photo");
    const catId = z.uuid().safeParse(form?.get("catId"));
    if (!(file instanceof File)) throw new AppError("invalid", "Choose a photo first.");
    if (!catId.success) throw new AppError("invalid", "Choose which cat this photo shows.");
    if (file.size > MAX_UPLOAD_BYTES) throw new AppError("invalid", "That photo is larger than 8 MB. Try a smaller one.");
    const cat = await asUser(async (tx) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('photo_upload', 12, 3600) as ok");
      if (!ok?.ok) throw new AppError("rate_limited", "That's a lot of uploads this hour. Try again later.");
      const c = await tx.one<{ name: string; coat: string | null }>("select name, coat from public.cats where id = $1 and state = 'active'", [catId.data]);
      if (!c) throw new AppError("not_found", "That cat isn't in your neighbourhood.");
      return c;
    });
    const img = await sanitiseImage(Buffer.from(await file.arrayBuffer()), { maxEdge: 1600 });
    const run = await analyseImage(img.full);
    await asUser((tx) => recordRun(tx, "photo_check", run));
    if (run.ok && run.data.people > 0) {
      throw new AppError("invalid", "A person may be visible in this photo, so it can't be shared. Crop them out or choose another photo.");
    }
    const id = randomUUID();
    const objectKey = newKey("p"), thumbKey = newKey("t"), mediumKey = newKey("m");
    await putObject(objectKey, img.full);
    await putObject(thumbKey, img.thumb);
    await putObject(mediumKey, img.medium);
    try {
      await asUser(async (tx) => {
        await createPhoto(tx, {
          id, catId: catId.data, purpose: "feed", visibility: "private", isReference: false, objectKey, thumbKey, mediumKey,
          width: img.width, height: img.height, bytes: img.full.length, reviewedByOwner: false, expiresAt: new Date(Date.now() + 60 * 60_000),
        });
        // only a photo with exactly one detected cat can later serve as a matching reference
        if (run.ok && run.data.cats === 1) await tx.exec("select api.store_embedding($1, $2, $3)", [id, run.data.embedding.model, run.data.embedding.vector]);
      });
    } catch (e) {
      await deleteObject(objectKey);
      await deleteObject(thumbKey);
      await deleteObject(mediumKey);
      throw e;
    }
    return json({
      photoId: id, catName: cat.name,
      checked: run.ok, objects: run.ok ? run.data.objects : [],
      warnings: [...(run.ok && run.data.cats === 0 ? ["no_cat"] : []), ...(run.ok && run.data.cats > 1 ? ["multiple_cats"] : []), ...(!run.ok ? ["unchecked"] : [])],
    });
  } catch (e) {
    return errorResponse(e);
  }
}
