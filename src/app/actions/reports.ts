"use server";
import { z } from "zod";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { fromLocalInput } from "@/lib/time";
import { CHECK_OUTCOMES, REPORT_STATUSES, REPORT_TYPES, URGENCIES } from "@/lib/types";
import { checkReport, submitReport, transitionReport } from "@/server/domain/reports";
import { asReader, asUser } from "@/web/session";

const submit = z.object({
  requestId: z.uuid(),
  type: z.enum(REPORT_TYPES),
  catId: z.uuid().nullable(),
  original: z.string().trim().min(5).max(4000),
  reviewed: z.string().trim().min(5).max(4000),
  descriptionSource: z.enum(["original", "helper", "helper_edited", "template"]),
  observedLocal: z.string().max(20).nullable(),
  zoneId: z.uuid().nullable(),
  urgency: z.enum(URGENCIES),
  preciseLocation: z.string().trim().max(300).nullable(),
  evidenceIds: z.array(z.uuid()).max(3),
});

/**
 * Send a report. From an account holder it is confidential: the reporter and this neighbourhood's moderators only.
 * A guest may send one too (words only: no photo, no exact place); the database marks it as a guest's and lets
 * the neighbourhood's verified caretakers read it, except a "possible abuse" report, which stays with moderators.
 */
export async function submitReportAction(input: z.input<typeof submit>): Promise<ActionResult<{ id: string }>> {
  try {
    const p = submit.safeParse(input);
    if (!p.success) throw new AppError("invalid", "Describe what you observed in at least a few words, then try again.");
    const s = p.data;
    const data = await asReader(async (tx, viewer) => {
      if (viewer.isGuest) {
        // Limits for guests live in the database (per guest and for all guests together); see migration 0011.
        s.preciseLocation = null;
        s.evidenceIds = [];
        s.reviewed = s.original;
        s.descriptionSource = "original";
      } else {
        const ok = await tx.one<{ ok: boolean }>("select api.rate_check('report_submit', 6, 3600) as ok");
        if (!ok?.ok) throw new AppError("rate_limited", "You've sent several reports this hour. If a cat is in immediate danger, contact your local animal welfare service directly.");
      }
      const observedAt = s.observedLocal ? fromLocalInput(s.observedLocal, viewer.membership.timeZone) : null;
      if (s.observedLocal && !observedAt) throw new AppError("invalid", "That time isn't valid.");
      if (observedAt && observedAt.getTime() > Date.now() + 60_000) throw new AppError("invalid", "The time you observed this can't be in the future.");
      return submitReport(tx, { ...s, observedAt });
    });
    return { ok: true, data: { id: data.id } };
  } catch (e) {
    return fail(e);
  }
}

const transition = z.object({ id: z.uuid(), to: z.enum(REPORT_STATUSES), reason: z.string().trim().min(3).max(500), version: z.number().int().positive(), referralConfirmed: z.boolean().default(false) });
export async function transitionReportAction(input: z.input<typeof transition>): Promise<ActionResult<{ version: number }>> {
  try {
    const p = transition.safeParse(input);
    if (!p.success) throw new AppError("invalid", "Give a short reason for this change.");
    const s = p.data;
    const version = await asUser((tx) => transitionReport(tx, s.id, s.to, s.reason, s.version, s.referralConfirmed));
    return { ok: true, data: { version } };
  } catch (e) {
    return fail(e);
  }
}

const text = z.object({ id: z.uuid(), body: z.string().trim().min(1).max(1000) });
/** Internal note: moderators only, never shown to the reporter. */
export async function addReportNoteAction(input: z.input<typeof text>): Promise<ActionResult> {
  try {
    const s = text.parse(input);
    await asUser((tx) => tx.exec("select api.report_add_note($1, $2)", [s.id, s.body]));
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

/** Message to the reporter. Checked for contact details, addresses and accusations before it is stored. */
export async function addReportUpdateAction(input: z.input<typeof text>): Promise<ActionResult> {
  try {
    const s = text.parse(input);
    await asUser((tx) => tx.exec("select api.report_add_update($1, $2)", [s.id, s.body]));
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

const check = z.object({ id: z.uuid(), action: z.enum(["take", "release", "done"]), outcome: z.enum(CHECK_OUTCOMES).nullable().default(null) });
/** A verified caretaker answers a guest's report: take it, give it back, or say what they found. */
export async function checkReportAction(input: z.input<typeof check>): Promise<ActionResult<{ version: number }>> {
  try {
    const p = check.safeParse(input);
    if (!p.success || (p.data.action === "done" && !p.data.outcome)) throw new AppError("invalid", "Say what you found, then try again.");
    const s = p.data;
    const version = await asUser((tx) => checkReport(tx, s.id, s.action, s.action === "done" ? s.outcome : null));
    return { ok: true, data: { version } };
  } catch (e) {
    return fail(e);
  }
}
