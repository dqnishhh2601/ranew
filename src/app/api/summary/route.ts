import { localDateKey } from "@/lib/time";
import { dailySummary } from "@/server/ai/summary";
import { loadToday } from "@/server/domain/today";
import { errorResponse, json } from "@/web/api";
import { asUser } from "@/web/session";

export const dynamic = "force-dynamic";

/**
 * Daily summary for the caller's neighbourhood. Built only from shared care records (never reports).
 * Cached per neighbourhood, local day and shared-data revision; the model run is recorded without its input.
 */
export async function GET() {
  try {
    const now = new Date();
    const ctx = await asUser(async (tx, viewer) => ({ viewer, today: await loadToday(tx, now, viewer.membership) }));
    const day = localDateKey(now, ctx.viewer.membership.timeZone);
    const summary = await dailySummary(ctx.viewer.membership.neighbourhoodId, day, ctx.today, (s, ms) => {
      void asUser(async (tx) => {
        await tx.exec("select api.log_ai_run('summary', 'local-worker', $1, $2, $3)", [s.model, ms, s.source === "ai" ? "ok" : s.fallback === "rejected" ? "rejected" : s.fallback === "timeout" ? "timeout" : s.fallback === "disabled" ? "disabled" : "error"]);
        await tx.exec("select api.track($1)", [s.source === "ai" ? "summary_ai" : "summary_template"]);
      }).catch(() => {});
    });
    return json(summary);
  } catch (e) {
    return errorResponse(e);
  }
}
