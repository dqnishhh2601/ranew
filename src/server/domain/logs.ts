import { AppError } from "@/lib/errors";
import { DETAILS, type CareLogItem, type EventType, type Unit } from "@/lib/types";
import type { Tx } from "../db";

type LogRow = {
  id: string; cat_id: string; cat_name: string; author_id: string; author_name: string | null; event_type: EventType;
  detail: string | null; amount: number | null; unit: Unit | null; note: string | null; occurred_at: Date; recorded_at: Date;
  directly_seen: boolean; source: string; voided_at: Date | null; void_reason: string | null; version: number;
};

const LOG_SELECT = `
  select l.id, l.cat_id, c.name as cat_name, l.author_id, p.display_name as author_name, l.event_type, l.detail,
         l.amount, l.unit, l.note, l.occurred_at, l.recorded_at, l.directly_seen, l.source, l.voided_at, l.void_reason, l.version
    from public.care_logs l
    join public.cats c on c.id = l.cat_id
    left join public.profiles p on p.user_id = l.author_id`;

function toItem(r: LogRow): CareLogItem {
  return {
    id: r.id, catId: r.cat_id, catName: r.cat_name, authorId: r.author_id, authorName: r.author_name ?? "A neighbour",
    eventType: r.event_type, detail: r.detail, amount: r.amount, unit: r.unit, note: r.note,
    occurredAt: r.occurred_at.toISOString(), recordedAt: r.recorded_at.toISOString(), directlySeen: r.directly_seen,
    source: r.source, voidedAt: r.voided_at?.toISOString() ?? null, voidReason: r.void_reason, version: r.version,
  };
}

/** Neighbourhood activity, newest event first (by when it happened, not when it was typed in). */
export async function recentActivity(tx: Tx, now: Date, limit = 20): Promise<CareLogItem[]> {
  const rows = await tx.rows<LogRow>(
    `${LOG_SELECT} where l.voided_at is null and l.occurred_at <= $1 order by l.occurred_at desc, l.recorded_at desc limit $2`,
    [now, limit],
  );
  return rows.map(toItem);
}

/** Full history for one cat, including voided entries (shown struck through). */
export async function catHistory(tx: Tx, catId: string, limit = 60): Promise<CareLogItem[]> {
  const rows = await tx.rows<LogRow>(`${LOG_SELECT} where l.cat_id = $1 order by l.occurred_at desc, l.recorded_at desc limit $2`, [catId, limit]);
  return rows.map(toItem);
}

export async function getLog(tx: Tx, id: string): Promise<CareLogItem | null> {
  const r = await tx.one<LogRow>(`${LOG_SELECT} where l.id = $1`, [id]);
  return r ? toItem(r) : null;
}

/** Same kinds of event for this cat in the last few hours — shown before saving so nobody repeats a feed unknowingly. */
export async function recentSimilar(tx: Tx, catId: string, types: EventType[], now: Date, hours = 6): Promise<CareLogItem[]> {
  if (!types.length) return [];
  const rows = await tx.rows<LogRow>(
    `${LOG_SELECT}
      where l.cat_id = $1 and l.event_type = any($2) and l.voided_at is null
        and l.occurred_at <= $3 and l.occurred_at > $3::timestamptz - make_interval(hours => $4)
      order by l.occurred_at desc limit 5`,
    [catId, types, now, hours],
  );
  return rows.map(toItem);
}

export interface CareAction {
  type: EventType;
  detail?: string | null;
  amount?: number | null;
  unit?: Unit | null;
}

export interface CareSubmission {
  catId: string;
  /** Client-generated once per submission. Retries and double taps reuse it, so they can never duplicate rows. */
  requestId: string;
  actions: CareAction[];
  occurredAt: Date;
  note?: string | null;
  directlySeen: boolean;
  source?: "manual" | "smart_text" | "smart_voice";
  /** Broad area of a direct sighting. Ignored unless the cat was actually seen: food left behind never carries a place. */
  zoneId?: string | null;
}

const MAX_BACKDATE_DAYS = 30;

/**
 * One row per action, all in the caller's transaction (all saved or none).
 * Returns the rows for this request id — the same rows on a retry.
 */
export async function logCare(tx: Tx, s: CareSubmission, now: Date = new Date()): Promise<CareLogItem[]> {
  if (!s.actions.length) throw new AppError("invalid", "Choose at least one thing you did.");
  const types = new Set(s.actions.map((a) => a.type));
  if (types.size !== s.actions.length) throw new AppError("invalid", "Each action can only appear once per log.");
  if (s.occurredAt.getTime() > now.getTime() + 60_000) throw new AppError("invalid", "The time can't be in the future.");
  if (s.occurredAt.getTime() < now.getTime() - MAX_BACKDATE_DAYS * 86_400_000) {
    throw new AppError("invalid", `Logs can go back at most ${MAX_BACKDATE_DAYS} days.`);
  }
  for (const a of s.actions) {
    if (a.detail && !DETAILS[a.type].includes(a.detail)) throw new AppError("invalid", "That detail doesn't fit the action.");
    if ((a.amount == null) !== (a.unit == null)) throw new AppError("invalid", "Give both an amount and a unit, or neither.");
    if (a.amount != null && (a.type !== "fed" && a.type !== "water")) throw new AppError("invalid", "Amounts only apply to food and water.");
  }
  // A Seen log is by definition a direct sighting. For everything else the person says whether they saw the cat.
  const seen = s.directlySeen || types.has("seen");
  const note = s.note?.trim() || null;
  for (const a of s.actions) {
    await tx.exec(
      `insert into public.care_logs (neighbourhood_id, cat_id, author_id, client_request_id, event_type, detail, amount, unit,
                                     note, occurred_at, directly_seen, source, zone_id)
       values (app.nid(), $1, app.uid(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       on conflict (author_id, client_request_id, event_type) do nothing`,
      [s.catId, s.requestId, a.type, a.detail ?? null, a.amount ?? null, a.unit ?? null, note, s.occurredAt, seen, s.source ?? "manual",
       seen ? s.zoneId ?? null : null],
    );
  }
  const rows = await tx.rows<LogRow>(
    `${LOG_SELECT} where l.author_id = app.uid() and l.client_request_id = $1 order by l.event_type`,
    [s.requestId],
  );
  if (!rows.length) throw new AppError("not_found", "That cat isn't in your neighbourhood.");
  return rows.map(toItem);
}

export interface LogCorrection {
  amount?: number | null;
  unit?: Unit | null;
  note?: string | null;
  detail?: string | null;
  occurredAt?: Date;
  directlySeen?: boolean;
}

async function explainNoChange(tx: Tx, id: string): Promise<never> {
  const r = await tx.one<{ author_id: string; me: string; mod: boolean }>(
    "select author_id, app.uid() as me, app.is_mod() as mod from public.care_logs where id = $1",
    [id],
  );
  if (!r) throw new AppError("not_found", "That log isn't in your neighbourhood.");
  if (r.author_id !== r.me && !r.mod) throw new AppError("forbidden", "Only the person who logged this, or a moderator, can change it.");
  throw new AppError("conflict", "This log changed while you were editing. Reload to see the latest version.");
}

export async function correctLog(tx: Tx, id: string, expectedVersion: number, patch: LogCorrection, reason: string | null, now: Date = new Date()): Promise<void> {
  if (patch.occurredAt && patch.occurredAt.getTime() > now.getTime() + 60_000) throw new AppError("invalid", "The time can't be in the future.");
  const cur = await tx.one<{ amount: number | null; unit: Unit | null; note: string | null; detail: string | null; occurred_at: Date; directly_seen: boolean; event_type: EventType }>(
    "select amount, unit, note, detail, occurred_at, directly_seen, event_type from public.care_logs where id = $1",
    [id],
  );
  if (!cur) throw new AppError("not_found", "That log isn't in your neighbourhood.");
  const next = {
    amount: patch.amount === undefined ? cur.amount : patch.amount,
    unit: patch.unit === undefined ? cur.unit : patch.unit,
    note: patch.note === undefined ? cur.note : patch.note?.trim() || null,
    detail: patch.detail === undefined ? cur.detail : patch.detail,
    occurredAt: patch.occurredAt ?? cur.occurred_at,
    directlySeen: cur.event_type === "seen" ? true : (patch.directlySeen ?? cur.directly_seen),
  };
  if ((next.amount == null) !== (next.unit == null)) throw new AppError("invalid", "Give both an amount and a unit, or neither.");
  await tx.exec("select set_config('app.change_reason', $1, true)", [reason?.trim() ?? ""]);
  const n = await tx.exec(
    `update public.care_logs set amount = $3, unit = $4, note = $5, detail = $6, occurred_at = $7, directly_seen = $8
      where id = $1 and version = $2`,
    [id, expectedVersion, next.amount, next.unit, next.note, next.detail, next.occurredAt, next.directlySeen],
  );
  if (n === 0) await explainNoChange(tx, id);
}

export async function voidLog(tx: Tx, id: string, expectedVersion: number, reason: string): Promise<void> {
  const why = reason.trim();
  if (why.length < 3) throw new AppError("invalid", "Say briefly why this log is being removed.");
  const n = await tx.exec("update public.care_logs set voided_at = now(), void_reason = $3 where id = $1 and version = $2 and voided_at is null", [id, expectedVersion, why]);
  if (n === 0) await explainNoChange(tx, id);
}

export async function restoreLog(tx: Tx, id: string, expectedVersion: number): Promise<void> {
  const n = await tx.exec("update public.care_logs set voided_at = null, void_reason = null where id = $1 and version = $2 and voided_at is not null", [id, expectedVersion]);
  if (n === 0) await explainNoChange(tx, id);
}

export interface LogRevision {
  action: "correct" | "void" | "restore";
  before: Record<string, unknown>;
  reason: string | null;
  editedByName: string;
  editedAt: string;
}

export async function logRevisions(tx: Tx, logId: string): Promise<LogRevision[]> {
  const rows = await tx.rows<{ action: LogRevision["action"]; before: Record<string, unknown>; reason: string | null; name: string | null; edited_at: Date }>(
    `select r.action, r.before, r.reason, p.display_name as name, r.edited_at
       from public.care_log_revisions r left join public.profiles p on p.user_id = r.edited_by
      where r.log_id = $1 order by r.edited_at`,
    [logId],
  );
  return rows.map((r) => ({ action: r.action, before: r.before, reason: r.reason, editedByName: r.name ?? "A neighbour", editedAt: r.edited_at.toISOString() }));
}

/** Monotonic counter of shared changes in the caller's neighbourhood (drives live refresh in other sessions). */
export async function revision(tx: Tx): Promise<number | null> {
  const r = await tx.one<{ revision: number }>("select revision from public.neighbourhood_revisions");
  return r?.revision ?? null;
}
