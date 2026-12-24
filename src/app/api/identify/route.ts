import { z } from "zod";
import { AppError } from "@/lib/errors";
import { identify } from "@/server/ai/identify";
import { MAX_UPLOAD_BYTES } from "@/server/images";
import { assertSameOrigin, errorResponse, json } from "@/web/api";
import { asUser, sessionToken } from "@/web/session";

export const dynamic = "force-dynamic";
const box = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0.02).max(1), h: z.number().min(0.02).max(1) });

/** Photo → up to three possible matches from the caller's own neighbourhood. Never links anything by itself. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 4096) throw new AppError("invalid", "That photo is larger than 8 MB. Try a smaller one.");
    const form = await req.formData().catch(() => null);
    const file = form?.get("photo");
    if (!(file instanceof File)) throw new AppError("invalid", "Choose a photo first.");
    if (file.size > MAX_UPLOAD_BYTES) throw new AppError("invalid", "That photo is larger than 8 MB. Try a smaller one.");
    let pick = null;
    const rawPick = form?.get("pick");
    if (typeof rawPick === "string" && rawPick) {
      const p = box.safeParse(JSON.parse(rawPick));
      if (!p.success) throw new AppError("invalid", "That selection isn't valid.");
      pick = p.data;
    }
    await asUser(async () => undefined); // caretakers only: guests use the prepared examples and never upload
    return json(await identify(await sessionToken(), Buffer.from(await file.arrayBuffer()), pick, form?.get("force") === "1"));
  } catch (e) {
    return errorResponse(e);
  }
}
