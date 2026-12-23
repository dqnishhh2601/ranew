"use server";
import { z } from "zod";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { bioFacts, draftBio, traceRefs, type BioDraft } from "@/server/ai/bio";
import { approveBio, getCat } from "@/server/domain/cats";
import { asUser } from "@/web/session";

/** Draft a bio from approved profile facts. Returns a draft only — nothing is saved. */
export async function draftBioAction(catId: string): Promise<ActionResult<BioDraft>> {
  try {
    z.uuid().parse(catId);
    const cat = await asUser(async (tx) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('bio_draft', 8, 600) as ok");
      if (!ok?.ok) throw new AppError("rate_limited", "That's a lot of drafts in a few minutes. Try again shortly, or write the bio yourself.");
      const c = await getCat(tx, catId, new Date());
      if (!c) throw new AppError("not_found", "That cat isn't in your neighbourhood.");
      return c;
    });
    const { draft, ms } = await draftBio(cat);
    await asUser(async (tx) => {
      if (draft.fallback !== "no_facts") await tx.exec("select api.log_ai_run('bio', 'local-worker', $1, $2, $3)", [draft.model, ms, draft.source === "ai" ? "ok" : draft.fallback === "rejected" ? "rejected" : draft.fallback === "timeout" ? "timeout" : draft.fallback === "disabled" ? "disabled" : "error"]).catch(() => {});
      await tx.exec("select api.track('bio_drafted')");
    });
    return { ok: true, data: draft };
  } catch (e) {
    return fail(e);
  }
}

const approve = z.object({ catId: z.uuid(), version: z.number().int().positive(), text: z.string().trim().max(280) });

/** A person approves (possibly edited) text. Fact references are recomputed from what was actually approved. */
export async function approveBioAction(input: z.input<typeof approve>): Promise<ActionResult> {
  try {
    const s = approve.parse(input);
    await asUser(async (tx) => {
      const cat = await getCat(tx, s.catId, new Date());
      if (!cat) throw new AppError("not_found", "That cat isn't in your neighbourhood.");
      const text = s.text || null;
      const refs = text ? traceRefs(text, cat.name, bioFacts(cat)).refs : null;
      await approveBio(tx, s.catId, text, refs, s.version);
      if (text) await tx.exec("select api.track('bio_approved')");
    });
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}
