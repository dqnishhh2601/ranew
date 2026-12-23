import { z } from "zod";
import { AppError } from "@/lib/errors";
import { neutralDraft } from "@/server/ai/reporthelper";
import { assertSameOrigin, errorResponse, json } from "@/web/api";
import { asUser } from "@/web/session";

export const dynamic = "force-dynamic";
const body = z.object({ text: z.string().trim().min(5).max(4000), consent: z.literal(true) });

/**
 * Optional wording help for a confidential report. Runs only on the reporter's explicit request, on the local
 * model. The text is processed in memory and is not stored, logged or added to any shared output.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AppError("invalid", "Write what you observed first.");
    await asUser(async (tx) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('report_helper', 6, 600) as ok");
      if (!ok?.ok) throw new AppError("rate_limited", "That's a lot of rewrites in a few minutes. You can send the report in your own words.");
    });
    const { draft, ms } = await neutralDraft(parsed.data.text);
    await asUser(async (tx) => {
      if (draft.fallback !== "too_short") {
        await tx.exec("select api.log_ai_run('report_helper', 'local-worker', $1, $2, $3)", [draft.model, ms, draft.source === "ai" ? "ok" : draft.fallback === "rejected" ? "rejected" : draft.fallback === "timeout" ? "timeout" : draft.fallback === "disabled" ? "disabled" : "error"]);
      }
      await tx.exec("select api.track('report_helper_used')");
    });
    return json(draft);
  } catch (e) {
    return errorResponse(e);
  }
}
