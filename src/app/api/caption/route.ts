import { z } from "zod";
import { AppError } from "@/lib/errors";
import { suggestCaptions } from "@/server/ai/caption";
import { assertSameOrigin, errorResponse, json } from "@/web/api";
import { asUser } from "@/web/session";

export const dynamic = "force-dynamic";
const OBJECTS = ["bench", "potted plant", "bowl", "chair", "couch", "bed", "book", "backpack", "handbag", "umbrella", "bicycle", "cup", "bird", "suitcase", "vase", "teddy bear"] as const;
const body = z.object({ photoId: z.uuid(), objects: z.array(z.enum(OBJECTS)).max(4).default([]) });

/** Caption ideas for the caller's own draft photo. Suggestions only — the owner picks, edits or ignores them. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AppError("invalid", "That request isn't valid.");
    const cat = await asUser(async (tx) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('caption', 12, 600) as ok");
      if (!ok?.ok) throw new AppError("rate_limited", "That's a lot of caption requests. Write your own, or try again shortly.");
      const c = await tx.one<{ name: string; coat: string | null }>(
        "select c.name, c.coat from public.photos p join public.cats c on c.id = p.cat_id where p.id = $1 and p.owner_id = app.uid() and p.visibility = 'private'", [parsed.data.photoId]);
      if (!c) throw new AppError("not_found", "That draft has expired. Upload the photo again.");
      return c;
    });
    const out = await suggestCaptions(cat.name, cat.coat, parsed.data.objects);
    await asUser(async (tx) => {
      await tx.exec("select api.log_ai_run('caption', 'local-worker', $1, $2, $3)", [out.model, out.ms, !out.fallback ? "ok" : out.fallback === "rejected" ? "rejected" : out.fallback === "timeout" ? "timeout" : out.fallback === "disabled" ? "disabled" : "error"]);
      await tx.exec("select api.track('caption_suggested')");
    });
    return json({ suggestions: out.suggestions, fallback: out.fallback });
  } catch (e) {
    return errorResponse(e);
  }
}
