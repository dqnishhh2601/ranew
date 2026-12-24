"use server";
import { z } from "zod";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { mergeCats, mergePreview, type MergeChoices, type MergePreview } from "@/server/domain/moderation";
import { asUser } from "@/web/session";

export async function requestVerificationAction(note: string): Promise<ActionResult> {
  try {
    const n = z.string().trim().max(400).parse(note);
    await asUser(async (tx) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('verification_request', 3, 86400) as ok");
      if (!ok?.ok) throw new AppError("rate_limited", "You've already asked recently. A moderator will get to it.");
      await tx.exec("select api.request_verification($1)", [n]);
    });
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

const decide = z.object({ requestId: z.uuid(), approve: z.boolean(), reason: z.string().trim().min(3).max(400) });
export async function decideVerificationAction(input: z.input<typeof decide>): Promise<ActionResult> {
  try {
    const p = decide.safeParse(input);
    if (!p.success) throw new AppError("invalid", "Give a short reason for your decision.");
    await asUser((tx) => tx.exec("select api.decide_verification($1, $2, $3)", [p.data.requestId, p.data.approve, p.data.reason]));
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

const revoke = z.object({ membershipId: z.uuid(), reason: z.string().trim().min(3).max(400) });
export async function revokeVerificationAction(input: z.input<typeof revoke>): Promise<ActionResult> {
  try {
    const p = revoke.safeParse(input);
    if (!p.success) throw new AppError("invalid", "Give a short reason.");
    await asUser((tx) => tx.exec("select api.revoke_verification($1, $2)", [p.data.membershipId, p.data.reason]));
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

const pair = z.object({ source: z.uuid(), target: z.uuid() });
export async function mergePreviewAction(input: z.input<typeof pair>): Promise<ActionResult<MergePreview>> {
  try {
    const s = pair.parse(input);
    return { ok: true, data: await asUser((tx) => mergePreview(tx, s.source, s.target)) };
  } catch (e) {
    return fail(e);
  }
}

const side = z.enum(["source", "target"]);
const merge = pair.extend({
  sourceVersion: z.number().int().positive(), targetVersion: z.number().int().positive(),
  choices: z.object({ name: side, zone_id: side, coat: side, markings: side, age: side, sterilised: side, bio: side, portrait: side, location: side }).partial(),
  confirmed: z.literal(true),
});
/** Merge two profiles of the same cat. All-or-nothing in one transaction; the old link redirects afterwards. */
export async function mergeCatsAction(input: z.input<typeof merge>): Promise<ActionResult<{ catId: string }>> {
  try {
    const p = merge.safeParse(input);
    if (!p.success) throw new AppError("invalid", "Confirm the merge before continuing.");
    const s = p.data;
    const catId = await asUser((tx) => mergeCats(tx, s.source, s.target, s.choices as MergeChoices, s.sourceVersion, s.targetVersion));
    return { ok: true, data: { catId } };
  } catch (e) {
    return fail(e);
  }
}

const mapHide = z.object({ catId: z.uuid(), hidden: z.boolean(), reason: z.string().trim().min(3).max(200) });
/** Moderators can keep a cat off the map (kittens, an injured cat, a dispute). The database checks the role and writes the audit entry. */
export async function setCatMapHiddenAction(input: z.input<typeof mapHide>): Promise<ActionResult> {
  try {
    const p = mapHide.safeParse(input);
    if (!p.success) throw new AppError("invalid", "Say briefly why, in at least three characters.");
    await asUser((tx) => tx.exec("select api.set_cat_map_hidden($1, $2, $3)", [p.data.catId, p.data.hidden, p.data.reason]));
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}
