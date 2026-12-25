// Ranew Fieldbook: thin readers and callers over db/migrations/0007_fieldbook.sql.
// Every stage, count and reviewer is derived inside the database from valid records. Nothing in this file
// takes a stage, a score or a reviewer from its caller.
import { AppError } from "@/lib/errors";
import {
  baseMark, celebrates, chapterName,
  type CardSummary, type FieldbookCardData, type FieldbookState, type HelperTask, type HistoryEntry, type HistoryKind,
  type Stage, type SubmissionStatus, type TaskKind, type TaskStatus, type TaskSubmission, type Together,
} from "@/lib/fieldbook";
import type { Tx } from "../db";

const iso = (d: Date | null) => (d ? d.toISOString() : null);
/** pg returns `date` columns as local-midnight Date objects; keep them as calendar keys. */
const day = (d: Date | string | null): string | null => {
  if (!d) return null;
  if (typeof d === "string") return d.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// ───────────────────────── switches ─────────────────────────

export async function fieldbookState(tx: Tx): Promise<FieldbookState> {
  const r = await tx.one<{ enabled: boolean; hidden: boolean; active: boolean; is_guest: boolean }>("select * from api.fieldbook_state()");
  return { enabled: !!r?.enabled, hidden: !!r?.hidden, active: !!r?.active, isGuest: !!r?.is_guest };
}

/** A member hides or shows Fieldbook for themselves. Care screens are the same either way. */
export async function setFieldbookHidden(tx: Tx, hidden: boolean): Promise<void> {
  await tx.exec("select api.fieldbook_set_hidden($1)", [hidden]);
}

/** A moderator switches Fieldbook on or off for the neighbourhood (audited, reversible, no records are lost). */
export async function setFieldbookEnabled(tx: Tx, enabled: boolean, reason: string): Promise<void> {
  await tx.exec("select api.fieldbook_set_enabled($1, $2)", [enabled, reason]);
}

// ───────────────────────── cards ─────────────────────────

/** One row of api.fieldbook_cards. api.guest_cards returns the same columns, so the guest game shares this mapper. */
export type CardRow = {
  cat_id: string; name: string; cat_state: "active" | "merged"; map_hidden: boolean; portrait_photo_id: string | null;
  portrait_focal: { card?: { x: number; y: number } } | null; coat: string | null; markings: string | null; fact: string | null;
  story: string | null; met: boolean; met_on: Date | string | null; stamp_id: string | null; contributions: number;
  first_helped_on: Date | string | null; last_helped_on: Date | string | null; pending: number; stage: Stage;
};

export function toCard(r: CardRow): FieldbookCardData {
  return {
    catId: r.cat_id, name: r.name, catState: r.cat_state, mapHidden: r.map_hidden, portraitPhotoId: r.portrait_photo_id,
    portraitFocus: r.portrait_focal?.card ?? null, coat: r.coat, markings: r.markings, fact: r.fact, story: r.story,
    met: r.met, metOn: day(r.met_on), stampId: r.stamp_id, contributions: r.contributions,
    firstHelpedOn: day(r.first_helped_on), lastHelpedOn: day(r.last_helped_on), pending: r.pending, stage: r.stage,
    base: baseMark({ met: r.met, days: r.contributions }),
  };
}

/** The caller's album: every cat they have a stamp, an approved contribution or a waiting answer for. Empty when Fieldbook is off or hidden. */
export async function listCards(tx: Tx): Promise<FieldbookCardData[]> {
  return (await tx.rows<CardRow>("select * from api.fieldbook_cards(null)")).map(toCard);
}

/** One cat's card for the caller, following merges. A 'browse' card when nothing has been earned; null when Fieldbook is off, hidden, or the cat is not theirs to see. */
export async function getCard(tx: Tx, catId: string): Promise<FieldbookCardData | null> {
  const r = await tx.one<CardRow>("select * from api.fieldbook_cards($1)", [catId]);
  return r ? toCard(r) : null;
}

/**
 * For the unobtrusive link on a cat's profile. One query. Null means render nothing at all
 * (guest, Fieldbook off, hidden by the member, or a cat outside the neighbourhood).
 */
export async function cardSummary(tx: Tx, catId: string): Promise<CardSummary | null> {
  const c = await getCard(tx, catId);
  if (!c) return null;
  return { catId: c.catId, name: c.name, stage: c.stage, chapter: chapterName(c.stage, c.base), pending: c.pending, celebrate: celebrates(c) };
}

export async function cardHistory(tx: Tx, catId: string): Promise<HistoryEntry[]> {
  const rows = await tx.rows<{ kind: HistoryKind; at: Date; local_date: Date | string; task_kind: TaskKind | null; task_title: string | null; reason: string | null; counted: boolean }>(
    "select * from api.fieldbook_card_history($1)", [catId]);
  return rows.map((r) => ({ kind: r.kind, at: r.at.toISOString(), localDate: day(r.local_date)!, taskKind: r.task_kind, taskTitle: r.task_title, reason: r.reason, counted: r.counted }));
}

/**
 * Call after a care save, in the same transaction, with the ids of the rows just written.
 * Returns the cats whose first-sighting stamp those rows earned (normally none or one). The stamp itself was
 * created by a database trigger; this only reads it. A retry with the same request returns the same answer.
 * Pass `concern: true` when the save also raised a follow-up: a concern is not a moment to celebrate.
 */
export async function newStampsForLogs(tx: Tx, logIds: string[], opts: { concern?: boolean } = {}): Promise<{ catId: string; name: string }[]> {
  if (!logIds.length || opts.concern) return [];
  const rows = await tx.rows<{ cat_id: string; name: string }>("select * from api.fieldbook_new_stamps($1::uuid[])", [logIds]);
  return rows.map((r) => ({ catId: r.cat_id, name: r.name }));
}

/**
 * For a page the app lands on straight after a save (the cat profile with `?saved=`), where the ids of the saved
 * rows are no longer to hand. Returns the cat only when the caller's most recent save for this cat is the very
 * one that earned their first-sighting stamp, moments ago; a later feed, a repeat sighting, a concern raised in
 * the same save, a hidden or merged profile, Fieldbook off or hidden all return null. A query string cannot
 * conjure a celebration: the answer comes from the records.
 */
export async function freshStamp(tx: Tx, catId: string, withinSeconds = 120): Promise<{ catId: string; name: string } | null> {
  const r = await tx.one<{ cat_id: string; name: string }>(
    `select k.cat_id, k.name
       from api.fieldbook_cards($1) k
       join public.fieldbook_stamps s on s.id = k.stamp_id
       join public.care_logs o on o.id = s.origin_log_id
      where k.met and k.cat_state = 'active' and not k.map_hidden and k.cat_id = $1
        and s.created_at > now() - make_interval(secs => $2)
        and o.client_request_id = (select l.client_request_id from public.care_logs l
                                    where l.cat_id = s.cat_id and l.author_id = (select app.uid())
                                    order by l.recorded_at desc, l.id desc limit 1)
        and not exists (select 1 from public.follow_ups f
                         where f.cat_id = s.cat_id and f.created_by = (select app.uid()) and f.created_at >= s.created_at - interval '1 minute')`,
    [catId, withinSeconds]);
  return r ? { catId: r.cat_id, name: r.name } : null;
}

/** "That wasn't me": the member removes their own stamp. Their care log is untouched. */
export async function removeOwnStamp(tx: Tx, catId: string): Promise<void> {
  await tx.exec("select api.fieldbook_remove_stamp($1)", [catId]);
}

export async function invalidateStamp(tx: Tx, stampId: string, reason: string): Promise<void> {
  await tx.exec("select api.fieldbook_invalidate_stamp($1, $2)", [stampId, reason]);
}

export async function restoreStamp(tx: Tx, stampId: string, reason: string): Promise<void> {
  await tx.exec("select api.fieldbook_restore_stamp($1, $2)", [stampId, reason]);
}

export interface StampForReview {
  id: string; memberName: string; catId: string; catName: string; metAt: string; createdAt: string;
  status: "valid" | "origin_voided" | "removed" | "invalidated"; reason: string | null;
  /** How many first-sighting stamps the same member earned in the 24 hours up to this one: a burst is worth a look. */
  sameDay: number;
}

/** Moderators only (row level security returns nothing to anyone else): recent first-sighting stamps, to spot made-up ones. */
export async function recentStamps(tx: Tx, limit = 20): Promise<StampForReview[]> {
  const rows = await tx.rows<{ id: string; member_name: string | null; cat_id: string; cat_name: string; met_at: Date; created_at: Date; status: StampForReview["status"]; status_reason: string | null; same_day: number }>(
    `select s.id, p.display_name as member_name, s.cat_id, c.name as cat_name, s.met_at, s.created_at, s.status, s.status_reason,
            (select count(*)::int from public.fieldbook_stamps o
              where o.member_id = s.member_id and o.status <> 'merged'
                and o.created_at <= s.created_at and o.created_at > s.created_at - interval '24 hours') as same_day
       from public.fieldbook_stamps s
       join public.cats c on c.id = s.cat_id
       left join public.profiles p on p.user_id = s.member_id
      where s.status <> 'merged' and (select app.is_mod())
      order by s.created_at desc limit $1`, [limit]);
  return rows.map((r) => ({
    id: r.id, memberName: r.member_name ?? "A neighbour", catId: r.cat_id, catName: r.cat_name, metAt: r.met_at.toISOString(),
    createdAt: r.created_at.toISOString(), status: r.status, reason: r.status_reason, sameDay: r.same_day,
  }));
}

// ───────────────────────── Yishun together ─────────────────────────

type TogetherJson = { week_start: string; total: number; done: number; new_this_week: number; postcard: boolean } | null;

/**
 * The shared weekly count for the expanded Home sheet. One cheap query, safe to run inside the Home
 * transaction: it returns null instead of raising for guests, when Fieldbook is off, or when the member hid it.
 */
export async function yishunTogether(tx: Tx): Promise<Together | null> {
  const r = await tx.one<{ t: TogetherJson }>("select api.fieldbook_together() as t");
  const t = r?.t;
  if (!t) return null;
  return { weekStart: String(t.week_start).slice(0, 10), total: Number(t.total), done: Number(t.done), newThisWeek: Number(t.new_this_week), postcard: !!t.postcard };
}

export interface Postcard { weekStart: string; unlockedAt: string; total: number }

export async function postcards(tx: Tx, limit = 8): Promise<Postcard[]> {
  const rows = await tx.rows<{ week_start: Date | string; unlocked_at: Date; total: number }>("select * from api.fieldbook_postcards($1)", [limit]);
  return rows.map((r) => ({ weekStart: day(r.week_start)!, unlockedAt: r.unlocked_at.toISOString(), total: r.total }));
}

// ───────────────────────── helper requests ─────────────────────────

type TaskRow = {
  id: string; cat_id: string; cat_name: string; cat_state: string; kind: TaskKind; title: string; detail: string | null; status: TaskStatus;
  assigned_to: string | null; assigned_to_name: string | null; claimed_by: string | null; claimed_by_name: string | null; claimed_at: Date | null;
  created_by: string; created_by_name: string | null; created_at: Date; closed_at: Date | null;
};

// Read under row level security: members of the neighbourhood, never guests.
const TASK_SELECT = `
  select t.id, t.cat_id, c.name as cat_name, c.state as cat_state, t.kind, t.title, t.detail, t.status,
         t.assigned_to, ap.display_name as assigned_to_name, t.claimed_by, cp.display_name as claimed_by_name, t.claimed_at,
         t.created_by, mp.display_name as created_by_name, t.created_at, t.closed_at
    from public.helper_tasks t
    join public.cats c on c.id = t.cat_id
    left join public.profiles ap on ap.user_id = t.assigned_to
    left join public.profiles cp on cp.user_id = t.claimed_by
    left join public.profiles mp on mp.user_id = t.created_by`;

const toTask = (r: TaskRow): HelperTask => ({
  id: r.id, catId: r.cat_id, catName: r.cat_name, catActive: r.cat_state === "active", kind: r.kind, title: r.title, detail: r.detail,
  status: r.status, assignedTo: r.assigned_to, assignedToName: r.assigned_to_name, claimedBy: r.claimed_by, claimedByName: r.claimed_by_name,
  claimedAt: iso(r.claimed_at), createdBy: r.created_by, createdByName: r.created_by_name ?? "A moderator", createdAt: r.created_at.toISOString(),
  closedAt: iso(r.closed_at),
});

/** Requests that still need someone, oldest first, then the most recently finished. */
export async function listTasks(tx: Tx, opts: { finishedLimit?: number } = {}): Promise<{ active: HelperTask[]; finished: HelperTask[] }> {
  const active = await tx.rows<TaskRow>(`${TASK_SELECT} where t.status in ('open', 'claimed', 'submitted') order by t.created_at, t.id`);
  const finished = await tx.rows<TaskRow>(`${TASK_SELECT} where t.status in ('done', 'closed') order by t.closed_at desc nulls last limit $1`, [opts.finishedLimit ?? 6]);
  return { active: active.map(toTask), finished: finished.map(toTask) };
}

export async function catTasks(tx: Tx, catId: string): Promise<HelperTask[]> {
  return (await tx.rows<TaskRow>(`${TASK_SELECT} where t.cat_id = $1 and t.status in ('open', 'claimed', 'submitted') order by t.created_at`, [catId])).map(toTask);
}

export async function getTask(tx: Tx, id: string): Promise<HelperTask | null> {
  const r = await tx.one<TaskRow>(`${TASK_SELECT} where t.id = $1`, [id]);
  return r ? toTask(r) : null;
}

type SubRow = {
  id: string; task_id: string; member_id: string; member_name: string | null; answer: string; occurred_at: Date; submitted_at: Date;
  status: SubmissionStatus; reviewer_name: string | null; reviewed_at: Date | null; review_reason: string | null; invalidation_reason: string | null;
};
const SUB_SELECT = `
  select s.id, s.task_id, s.member_id, mp.display_name as member_name, s.answer, s.occurred_at, s.submitted_at, s.status,
         rp.display_name as reviewer_name, s.reviewed_at, s.review_reason, s.invalidation_reason
    from public.helper_task_submissions s
    left join public.profiles mp on mp.user_id = s.member_id
    left join public.profiles rp on rp.user_id = s.reviewer_id`;
const toSub = (r: SubRow): TaskSubmission => ({
  id: r.id, taskId: r.task_id, memberId: r.member_id, memberName: r.member_name ?? "A neighbour", answer: r.answer,
  occurredAt: r.occurred_at.toISOString(), submittedAt: r.submitted_at.toISOString(), status: r.status,
  reviewerName: r.reviewer_name, reviewedAt: iso(r.reviewed_at), reason: r.invalidation_reason ?? r.review_reason,
});

/** Answers for one request that the caller may see: their own, or all of them for a moderator. Newest first. */
export async function taskSubmissions(tx: Tx, taskId: string): Promise<TaskSubmission[]> {
  return (await tx.rows<SubRow>(`${SUB_SELECT} where s.task_id = $1 order by s.submitted_at desc, s.id`, [taskId])).map(toSub);
}

export interface ReviewItem { submission: TaskSubmission; task: HelperTask }

/** Moderators: answers waiting for a decision (oldest first), or recently approved ones that can still be withdrawn. */
export async function reviewQueue(tx: Tx, which: "pending" | "approved" = "pending", limit = 30): Promise<ReviewItem[]> {
  const subs = await tx.rows<SubRow>(
    `${SUB_SELECT} where s.neighbourhood_id = (select app.nid()) and (select app.is_mod()) and s.status = $1
      order by ${which === "pending" ? "s.submitted_at" : "s.reviewed_at desc"} limit $2`, [which, limit]);
  if (!subs.length) return [];
  const tasks = await tx.rows<TaskRow>(`${TASK_SELECT} where t.id = any($1::uuid[])`, [subs.map((s) => s.task_id)]);
  const byId = new Map(tasks.map((t) => [t.id, toTask(t)]));
  return subs.flatMap((s) => (byId.has(s.task_id) ? [{ submission: toSub(s), task: byId.get(s.task_id)! }] : []));
}

/** How many answers are waiting for a moderator who is allowed to review them (never their own). 0 for non-moderators. */
export async function pendingReviewCount(tx: Tx): Promise<number> {
  const r = await tx.one<{ n: number }>(
    `select count(*)::int as n from public.helper_task_submissions s
      where s.neighbourhood_id = (select app.nid()) and (select app.is_mod()) and s.status = 'pending' and s.member_id <> (select app.uid())`);
  return r?.n ?? 0;
}

export interface NewTask { catId: string; kind: TaskKind; title: string; detail: string | null; assigneeId: string | null; confirmEveryday: boolean }

export async function createTask(tx: Tx, input: NewTask): Promise<string> {
  const r = await tx.one<{ id: string }>("select api.helper_task_create($1, $2, $3, $4, $5, $6) as id",
    [input.catId, input.kind, input.title, input.detail, input.assigneeId, input.confirmEveryday]);
  return r!.id;
}

export async function claimTask(tx: Tx, taskId: string): Promise<void> {
  await tx.exec("select api.helper_task_claim($1)", [taskId]);
}

export async function releaseTask(tx: Tx, taskId: string): Promise<void> {
  await tx.exec("select api.helper_task_release($1)", [taskId]);
}

/** `requestId` is chosen once by the client per answer, so a retry, a double tap or a second tab returns the same row. */
export async function submitTask(tx: Tx, input: { taskId: string; requestId: string; answer: string; occurredAt: Date | null }): Promise<string> {
  if (input.answer.trim().length < 3) throw new AppError("invalid", "Say what you found before sending.");
  const r = await tx.one<{ id: string }>("select api.helper_task_submit($1, $2, $3, $4) as id", [input.taskId, input.requestId, input.answer, input.occurredAt]);
  return r!.id;
}

/** The reviewer is whoever is signed in; it is never passed in. */
export async function reviewSubmission(tx: Tx, submissionId: string, approve: boolean, reason: string | null): Promise<void> {
  if (!approve && (reason?.trim().length ?? 0) < 3) throw new AppError("invalid", "Say briefly what needs changing.");
  await tx.exec("select api.helper_task_review($1, $2, $3)", [submissionId, approve, reason]);
}

export async function reopenTask(tx: Tx, taskId: string, reason: string): Promise<void> {
  await tx.exec("select api.helper_task_reopen($1, $2)", [taskId, reason]);
}

export async function invalidateApproval(tx: Tx, submissionId: string, reason: string): Promise<void> {
  await tx.exec("select api.helper_task_invalidate($1, $2)", [submissionId, reason]);
}

export async function closeTask(tx: Tx, taskId: string, reason: string): Promise<void> {
  await tx.exec("select api.helper_task_close($1, $2)", [taskId, reason]);
}

export interface TaskEvent { action: string; actorName: string; reason: string | null; at: string }

/** Moderators only: the append-only trail for one request. */
export async function taskEvents(tx: Tx, taskId: string): Promise<TaskEvent[]> {
  const rows = await tx.rows<{ action: string; name: string | null; reason: string | null; at: Date }>(
    `select e.action, p.display_name as name, e.reason, e.at
       from public.helper_task_events e left join public.profiles p on p.user_id = e.actor_id
      where e.task_id = $1 order by e.at, e.id`, [taskId]);
  return rows.map((r) => ({ action: r.action, actorName: r.name ?? "A neighbour", reason: r.reason, at: r.at.toISOString() }));
}

export interface PilotCounts {
  days: number; requestsEligible: number; requestsDoneReviewed: number; answersSentBack: number; approvalsWithdrawn: number;
  reviewDecisions: number; medianHoursToDone: number | null; peopleHelping: number; firstSightingStamps: number;
  stampsRemovedByMember: number; stampsInvalidated: number;
}

/** Moderators only: aggregate counts for the opt-in pilot. Numbers only. */
export async function pilotCounts(tx: Tx, days = 28): Promise<PilotCounts> {
  const r = await tx.one<{ m: Record<string, number | null> }>("select api.helper_task_metrics($1) as m", [days]);
  const m = r!.m;
  const n = (k: string) => Number(m[k] ?? 0);
  return {
    days: n("days"), requestsEligible: n("requests_eligible"), requestsDoneReviewed: n("requests_done_reviewed"),
    answersSentBack: n("answers_sent_back"), approvalsWithdrawn: n("approvals_withdrawn"), reviewDecisions: n("review_decisions"),
    medianHoursToDone: m.median_hours_to_done == null ? null : Number(m.median_hours_to_done), peopleHelping: n("people_helping"),
    firstSightingStamps: n("first_sighting_stamps"), stampsRemovedByMember: n("stamps_removed_by_member"), stampsInvalidated: n("stamps_invalidated"),
  };
}

/** Members a moderator can ask by name (everyone active in the neighbourhood except the moderator themselves). */
export async function assignableMembers(tx: Tx): Promise<{ id: string; name: string }[]> {
  const rows = await tx.rows<{ id: string; name: string | null }>(
    `select m.user_id as id, p.display_name as name
       from public.memberships m left join public.profiles p on p.user_id = m.user_id
      where m.neighbourhood_id = (select app.nid()) and m.status = 'active' and m.user_id <> (select app.uid())
      order by lower(p.display_name)`);
  return rows.map((r) => ({ id: r.id, name: r.name ?? "A neighbour" }));
}

/** Active cats a moderator can write a request about. Names only, plus whether the cat is kept off the map. */
export async function taskCats(tx: Tx): Promise<{ id: string; name: string; mapHidden: boolean }[]> {
  const rows = await tx.rows<{ id: string; name: string; map_hidden: boolean }>(
    `select c.id, c.name, c.map_hidden from public.cats c
      where c.neighbourhood_id = (select app.nid()) and c.state = 'active' order by lower(c.name), c.id`);
  return rows.map((r) => ({ id: r.id, name: r.name, mapHidden: r.map_hidden }));
}
