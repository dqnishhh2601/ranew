import { randomUUID } from "node:crypto";
import { AppError } from "@/lib/errors";
import { MAX_UPLOAD_BYTES, sanitiseImage } from "@/server/images";
import { deleteObject, newKey, putObject } from "@/server/storage";
import { assertSameOrigin, errorResponse, json } from "@/web/api";
import { asUser } from "@/web/session";

export const dynamic = "force-dynamic";

/** Attach a photo to a report draft. Stored privately; readable only by the uploader until the report is sent. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    await asUser(async (tx) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('evidence_upload', 12, 3600) as ok");
      if (!ok?.ok) throw new AppError("rate_limited", "That's a lot of uploads. You can send the report without more photos.");
    });
    const form = await req.formData().catch(() => null);
    const file = form?.get("photo");
    if (!(file instanceof File)) throw new AppError("invalid", "Choose a photo first.");
    if (file.size > MAX_UPLOAD_BYTES) throw new AppError("invalid", "That photo is larger than 8 MB. Try a smaller one.");
    const img = await sanitiseImage(Buffer.from(await file.arrayBuffer()), { maxEdge: 1600 });
    const id = randomUUID();
    const key = newKey("e");
    await putObject(key, img.full);
    try {
      await asUser((tx) => tx.exec("insert into public.report_evidence (id, neighbourhood_id, uploader_id, object_key, width, height, bytes) values ($1, app.nid(), app.uid(), $2, $3, $4, $5)", [id, key, img.width, img.height, img.full.length]));
    } catch (e) {
      await deleteObject(key);
      throw e;
    }
    return json({ id });
  } catch (e) {
    return errorResponse(e);
  }
}
