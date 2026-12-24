import { z } from "zod";
import { AppError } from "@/lib/errors";
import { parseSmartLog, type CatRef } from "@/lib/smartlog/rules";
import { localParts } from "@/lib/time";
import { assist } from "@/server/ai/smartlog";
import { aiEnabled, recordRun } from "@/server/ai/worker";
import { assertSameOrigin, errorResponse, json } from "@/web/api";
import { asUser } from "@/web/session";

export const dynamic = "force-dynamic";
const body = z.object({ text: z.string().trim().min(2).max(400), mode: z.enum(["rules", "assist"]).default("rules"), voice: z.boolean().default(false) });

/**
 * mode "rules": instant deterministic draft. mode "assist": the local model's cross-checked second opinion
 * (off by default — see below).
 * Nothing is saved here — the person reviews the draft and saves through the normal log-care action.
 * The message text is not stored or logged.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AppError("invalid", "Say or type a short sentence about what you did.");
    const { text, mode, voice } = parsed.data;
    const ctx = await asUser(async (tx, viewer) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check($1, $2, 600) as ok", [mode === "assist" ? "smartlog_assist" : "smartlog", mode === "assist" ? 20 : 40]);
      if (!ok?.ok) throw new AppError("rate_limited", "That's a lot of smart logs in a few minutes. Try again shortly, or use Log care.");
      const cats = await tx.rows<CatRef>("select id, name, aliases from public.cats where state = 'active' order by name");
      if (mode === "rules") await tx.exec("select api.track($1)", [voice ? "smartlog_voice" : "smartlog_parsed"]);
      return { cats, timeZone: viewer.membership.timeZone };
    });
    const p = localParts(new Date(), ctx.timeZone);
    const rules = parseSmartLog(text, ctx.cats, { y: p.y, m: p.m, d: p.d, h: p.h, min: p.min });
    // The language model's "second opinion" is off unless SMARTLOG_ASSIST=1. Measured on 40 annotated phrases it added
    // no correct action or concern and 21 wrong offers (docs/evidence/model-evaluation.md), so the draft is rules-only.
    const assistOn = aiEnabled() && process.env.SMARTLOG_ASSIST === "1";
    if (mode === "rules") return json({ draft: rules, aiAvailable: assistOn, assist: assistOn ? "on" : "off" });
    if (!assistOn) return json({ status: "disabled" });

    const { run, assist: a } = await assist(text, ctx.cats, rules);
    await asUser((tx) => recordRun(tx, "smartlog", run, run.ok && !a ? "invalid_output" : undefined));
    if (!run.ok) return json({ status: run.reason });
    if (!a) return json({ status: "invalid_output" });
    return json({ status: "ok", model: run.model, ms: run.ms, suggestions: a.suggestions, concern: a.concern, dropped: a.dropped, agreed: a.agreed });
  } catch (e) {
    return errorResponse(e);
  }
}
