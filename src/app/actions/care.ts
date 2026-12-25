"use server";
import { newStampsForLogs } from "@/server/domain/fieldbook";
import { guestNewCards } from "@/server/domain/guestGame";
import { features } from "@/server/features";
import { z } from "zod";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { EVENT_TYPES, FOLLOW_UP_CATEGORIES, UNITS } from "@/lib/types";
import { fromLocalInput } from "@/lib/time";
import { actOnFollowUp, openFollowUp } from "@/server/domain/followups";
import { correctLog, logCare, restoreLog, voidLog } from "@/server/domain/logs";
import { asReader, asUser, GUEST_BLOCKED } from "@/web/session";

const uuid = z.uuid();
const actionSchema = z.object({
  type: z.enum(EVENT_TYPES),
  detail: z.string().max(20).nullish(),
  amount: z.number().positive().max(5000).nullish(),
  unit: z.enum(UNITS).nullish(),
});
const submissionSchema = z.object({
  catId: uuid,
  requestId: uuid,
  actions: z.array(actionSchema).min(1).max(5),
  /** null = now (server time). Otherwise a datetime-local value in the neighbourhood's zone. */
  localTime: z.string().max(20).nullable(),
  note: z.string().max(280).nullish(),
  directlySeen: z.boolean(),
  source: z.enum(["manual", "smart_text", "smart_voice"]).default("manual"),
  followUp: z.object({ category: z.enum(FOLLOW_UP_CATEGORIES), note: z.string().max(200).nullish() }).nullish(),
  /** The form was showing "fed recently by a neighbour" when Save was pressed. Counted only if the server agrees. */
  repeatWarningShown: z.boolean().default(false),
  /** Broad area for a direct sighting (an approved zone of this neighbourhood). */
  zoneId: uuid.nullish(),
});
export type CareSubmissionInput = z.input<typeof submissionSchema>;

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new AppError("invalid", "Some of those details aren't valid. Check and try again.");
  return r.data;
}

/**
 * Save a care log (one row per action, all or nothing). Safe to retry with the same requestId.
 * `newStamps`: for a member, the cats whose first-sighting stamp this save earned. For a guest (`practice: true`),
 * the demo cats whose private guest card this save earned.
 */
export async function logCareAction(input: CareSubmissionInput): Promise<ActionResult<{ logIds: string[]; followUpId: string | null; logs: { id: string; version: number; eventType: string }[]; practice: boolean; newStamps: { catId: string; name: string }[] }>> {
  try {
    const s = parse(submissionSchema, input);
    const data = await asReader(async (tx, viewer) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('log_care', 40, 600) as ok");
      if (!ok?.ok) throw new AppError("rate_limited", "That's a lot of logs in a few minutes. Take a breath and try again shortly.");
      const now = new Date();
      const occurredAt = s.localTime ? fromLocalInput(s.localTime, viewer.membership.timeZone) : now;
      if (!occurredAt) throw new AppError("invalid", "That time isn't valid.");
      if (viewer.isGuest && s.followUp) throw new AppError("forbidden", GUEST_BLOCKED);
      // Before writing: did another neighbour feed this cat in the last three hours? (a count for the impact plan, no content)
      const repeat = s.repeatWarningShown && s.actions.some((x) => x.type === "fed")
        ? await tx.one<{ yes: boolean; retry: boolean }>(
            `select exists (select 1 from public.care_logs where cat_id = $1 and event_type = 'fed' and voided_at is null
                              and author_id <> (select app.uid()) and occurred_at > now() - interval '180 minutes') as yes,
                    exists (select 1 from public.care_logs where client_request_id = $2 and author_id = (select app.uid())) as retry`,
            [s.catId, s.requestId])
        : null;
      const rows = await logCare(tx, { ...s, occurredAt }, now);
      if (repeat?.yes && !repeat.retry) await tx.exec("select api.track('repeat_feed_logged_anyway')");
      let followUpId: string | null = null;
      if (s.followUp) {
        // Idempotent with the log: only open it if this request has not already produced one.
        const existing = await tx.one<{ id: string }>("select id from public.follow_ups where origin_log_id = any($1) limit 1", [rows.map((r) => r.id)]);
        followUpId = existing?.id ?? (await openFollowUp(tx, { catId: s.catId, category: s.followUp.category, note: s.followUp.note, originLogId: rows[0].id }));
      }
      // Fieldbook: did this save record the member's first own sighting of the cat? Never when the game is off.
      // A guest's practice save reports the private demo card it earned instead (the guest game, never a member stamp).
      const ids = rows.map((r) => r.id);
      const newStamps = !features().fieldbook ? []
        : viewer.isGuest ? await guestNewCards(tx, ids).catch(() => [])
        : await newStampsForLogs(tx, ids, { concern: !!followUpId }).catch(() => []);
      return { logIds: rows.map((r) => r.id), followUpId, logs: rows.map((r) => ({ id: r.id, version: r.version, eventType: r.eventType })), practice: viewer.isGuest, newStamps };
    });
    return { ok: true, data };
  } catch (e) {
    return fail(e);
  }
}

const correctionSchema = z.object({
  id: uuid,
  version: z.number().int().positive(),
  amount: z.number().positive().max(5000).nullable(),
  unit: z.enum(UNITS).nullable(),
  note: z.string().max(280).nullable(),
  detail: z.string().max(20).nullable(),
  localTime: z.string().max(20),
  directlySeen: z.boolean(),
  reason: z.string().max(200).nullable(),
});

export async function correctLogAction(input: z.input<typeof correctionSchema>): Promise<ActionResult> {
  try {
    const s = parse(correctionSchema, input);
    await asReader(async (tx, viewer) => {
      const occurredAt = fromLocalInput(s.localTime, viewer.membership.timeZone);
      if (!occurredAt) throw new AppError("invalid", "That time isn't valid.");
      await correctLog(tx, s.id, s.version, { amount: s.amount, unit: s.unit, note: s.note, detail: s.detail, occurredAt, directlySeen: s.directlySeen }, s.reason);
    });
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function voidLogAction(id: string, version: number, reason: string): Promise<ActionResult> {
  try {
    parse(uuid, id);
    await asReader((tx) => voidLog(tx, id, version, reason));
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function restoreLogAction(id: string, version: number): Promise<ActionResult> {
  try {
    parse(uuid, id);
    await asReader((tx) => restoreLog(tx, id, version));
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function followUpAction(id: string, action: "claim" | "release" | "resolve" | "reopen", text?: string): Promise<ActionResult> {
  try {
    parse(uuid, id);
    parse(z.enum(["claim", "release", "resolve", "reopen"]), action);
    await asUser((tx) => actOnFollowUp(tx, id, action, text?.slice(0, 280)));
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function openFollowUpAction(catId: string, category: string, note: string): Promise<ActionResult<{ id: string }>> {
  try {
    const c = parse(z.enum(FOLLOW_UP_CATEGORIES), category);
    parse(uuid, catId);
    const id = await asUser((tx) => openFollowUp(tx, { catId, category: c, note: note.slice(0, 200) }));
    return { ok: true, data: { id } };
  } catch (e) {
    return fail(e);
  }
}

/** The log form showed the "fed recently" warning. A count only; failures are ignored. */
export async function repeatWarningShownAction(catId: string): Promise<void> {
  try {
    if (!uuid.safeParse(catId).success) return;
    await asUser(async (tx) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('repeat_warning', 30, 600) as ok");
      if (ok?.ok) await tx.exec("select api.track('repeat_feed_warning_shown')");
    });
  } catch {
    /* a metric must never get in the way of logging care */
  }
}
