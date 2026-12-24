// Ranew Fieldbook: shared shapes, wording and the rules in plain functions.
// The database is the authority (db/migrations/0007_fieldbook.sql derives every stage from valid records).
// The functions here mirror those rules for wording, for the guest sample and for unit tests; nothing a
// browser sends is ever used as a stage, a count or a reviewer.
import { localDateKey, localParts, zonedToUtc } from "./time";

export const FIELDBOOK_RULE_VERSION = 1;
/** Approved contributions on this many different local dates complete a card. */
export const FRIEND_DAYS = 3;

export type Stage = "browse" | "met" | "helping" | "friend";
/** How the card began: a genuine sighting, or a first approved contribution made without seeing the cat. */
export type BaseMark = "met" | "introduced" | null;

export const TASK_KINDS = ["profile_detail", "care_check", "duplicate_review"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
export type TaskStatus = "open" | "claimed" | "submitted" | "done" | "closed";
export type SubmissionStatus = "pending" | "approved" | "rejected" | "invalidated" | "withdrawn";

export const TASK_KIND_LABEL: Record<TaskKind, string> = {
  profile_detail: "Profile detail",
  care_check: "Care check",
  duplicate_review: "Duplicate review",
};
/** Shown when a moderator chooses a kind and at the top of a request. */
export const TASK_KIND_HELP: Record<TaskKind, string> = {
  profile_detail: "Check or correct one named detail on a profile. Can be done from home.",
  care_check: "An everyday check that needs someone who is already nearby. Never a welfare concern.",
  duplicate_review: "Compare two profiles and say whether they read as the same cat. Can be done from home.",
};
export const TASK_REMOTE: Record<TaskKind, boolean> = { profile_detail: true, care_check: false, duplicate_review: true };

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  open: "Open",
  claimed: "In hand",
  submitted: "Waiting for review",
  done: "Done and reviewed",
  closed: "Closed",
};

// ───────────────────────── stage rules ─────────────────────────

/** One effective contribution per local day: the distinct local dates on which approved help happened. */
export function effectiveDates(occurredAt: (Date | string)[], tz: string): string[] {
  const days = new Set<string>();
  for (const at of occurredAt) days.add(localDateKey(typeof at === "string" ? new Date(at) : at, tz));
  return [...days].sort();
}

export function stageFor(input: { met: boolean; days: number }): Stage {
  if (input.days >= FRIEND_DAYS) return "friend";
  if (input.days >= 1) return "helping";
  return input.met ? "met" : "browse";
}

/** "Met" is only ever a genuine sighting. A card that began with remote help is marked "Introduced". */
export function baseMark(input: { met: boolean; days: number }): BaseMark {
  if (input.met) return "met";
  return input.days >= 1 ? "introduced" : null;
}

export const CHAPTER: Record<Exclude<Stage, "browse">, string> = {
  met: "First hello",
  helping: "A helping hand",
  friend: "Neighbourhood friend",
};

export function chapterName(stage: Stage, base: BaseMark): string | null {
  if (stage === "browse") return null;
  if (stage === "met") return CHAPTER.met;
  return CHAPTER[stage] + (base === "introduced" ? " · Introduced" : "");
}

/** Celebration is for active cats that are on the map. A hidden or merged profile keeps a plain, quiet card. */
export function celebrates(card: { catState: string; mapHidden: boolean; stage: Stage }): boolean {
  return card.stage !== "browse" && card.catState === "active" && !card.mapHidden;
}

/** The time a member says the help happened must sit between picking the request up and now. */
export function occurrenceProblem(occurredAt: Date, claimedAt: Date, now: Date): "future" | "before_claim" | null {
  if (occurredAt.getTime() > now.getTime() + 120_000) return "future";
  if (occurredAt.getTime() < claimedAt.getTime()) return "before_claim";
  return null;
}

// ───────────────────────── weekly list ─────────────────────────

/** The local Monday that starts the week containing `now`, and the instant of its 00:00. */
export function weekWindow(now: Date, tz: string): { weekStart: string; cutoff: Date } {
  const p = localParts(now, tz);
  const back = (p.weekday + 6) % 7; // Monday = 0
  const monday = new Date(Date.UTC(p.y, p.m - 1, p.d - back));
  const y = monday.getUTCFullYear(), m = monday.getUTCMonth() + 1, d = monday.getUTCDate();
  return { weekStart: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, cutoff: zonedToUtc(y, m, d, 0, 0, tz) };
}

export interface Together {
  weekStart: string;
  /** Requests that were open when the week began and have not been withdrawn since. */
  total: number;
  /** Of those, the ones done and reviewed by someone other than the person who did them. */
  done: number;
  /** Requests written down after the week began: shown straight away, outside the weekly list. */
  newThisWeek: number;
  postcard: boolean;
}

export type TogetherState = "none" | "underway" | "complete";

export function togetherState(t: Pick<Together, "total" | "done">): TogetherState {
  if (t.total <= 0) return "none"; // never a bar, never a division
  return t.done >= t.total ? "complete" : "underway";
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** One plain sentence for the Home sheet and the Fieldbook page. No percentages, no countdown. */
export function togetherLine(t: Pick<Together, "total" | "done">, place: string): string {
  switch (togetherState(t)) {
    case "none":
      return `No requests were open when this week began. Nothing is waiting on ${place} right now.`;
    case "complete":
      return t.total === 1
        ? "The one request on this week's list is done and checked."
        : `All ${t.total} requests on this week's list are done and checked.`;
    case "underway":
      return `${t.done} of ${t.total} ${plural(t.total, "request", "requests")} on this week's list ${plural(t.done, "is", "are")} done and checked.`;
  }
}

export function newThisWeekLine(n: number): string | null {
  if (n <= 0) return null;
  return `${n} new ${plural(n, "request", "requests")} since Monday.`;
}

// ───────────────────────── wording ─────────────────────────

const possessive = (name: string) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

/** The human reason a card changed. Says what a person did and who checked it; never anything about the cat. */
export function contributionReason(kind: TaskKind, catName: string): string {
  switch (kind) {
    case "profile_detail":
      return `A neighbour confirmed your help with ${possessive(catName)} profile.`;
    case "care_check":
      return `A neighbour confirmed your care check for ${catName}.`;
    case "duplicate_review":
      return `A moderator confirmed your duplicate review for ${catName}.`;
  }
}

export type HistoryKind =
  | "stamp_valid" | "stamp_origin_voided" | "stamp_removed" | "stamp_invalidated"
  | "task_approved" | "task_pending" | "task_rejected" | "task_invalidated" | "task_withdrawn";

export interface HistoryEntry {
  kind: HistoryKind;
  at: string;
  localDate: string;
  taskKind: TaskKind | null;
  taskTitle: string | null;
  reason: string | null;
  /** True for the records the card's stage is built from. */
  counted: boolean;
}

export type HistoryTone = "counted" | "waiting" | "changed" | "note";

/** One line per record on the card's "Why this changed" list. */
export function historyLine(e: HistoryEntry, catName: string): { text: string; tone: HistoryTone } {
  switch (e.kind) {
    case "stamp_valid":
      return { text: `You saved your first sighting of ${catName}.`, tone: "counted" };
    case "stamp_origin_voided":
      return { text: "The sighting behind your stamp was removed, so the stamp is no longer shown.", tone: "changed" };
    case "stamp_removed":
      return { text: "You took your stamp off this card.", tone: "changed" };
    case "stamp_invalidated":
      return { text: "A moderator removed the stamp from this card.", tone: "changed" };
    case "task_approved":
      return e.counted
        ? { text: contributionReason(e.taskKind ?? "profile_detail", catName), tone: "counted" }
        : { text: "Also confirmed that day. One change a day shows on the card; the help itself is recorded as usual.", tone: "note" };
    case "task_pending":
      return { text: "Your answer is waiting for a neighbour to review it.", tone: "waiting" };
    case "task_rejected":
      return { text: "A moderator sent your answer back.", tone: "changed" };
    case "task_invalidated":
      return { text: "An earlier approval was withdrawn, so it no longer shows on the card.", tone: "changed" };
    case "task_withdrawn":
      return { text: "The request was closed before your answer was reviewed.", tone: "changed" };
  }
}

/** A completed card tells the approved bio. Without one it states recorded facts only. */
export function storyFor(card: { name: string; story: string | null; coat: string | null; markings: string | null; fact: string | null }): { text: string; approvedBio: boolean } {
  if (card.story?.trim()) return { text: card.story.trim(), approvedBio: true };
  const parts: string[] = [];
  if (card.coat?.trim()) parts.push(`${card.name}: ${lowerFirst(card.coat.trim())}.`);
  if (card.markings?.trim()) parts.push(`${sentence(card.markings.trim())}`);
  if (card.fact?.trim()) parts.push(`${sentence(card.fact.trim())}`);
  if (!parts.length) return { text: `${card.name} is one of this neighbourhood's cats. The profile has no description yet.`, approvedBio: false };
  return { text: parts.join(" "), approvedBio: false };
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-21" → "21 Dec 2026" (a calendar date, already local). */
export function dateLabel(key: string | null): string {
  const m = key ? /^(\d{4})-(\d{2})-(\d{2})/.exec(key) : null;
  if (!m) return "";
  return `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}`;
}
/** Compact form for the round stamp: "21 DEC". */
export function stampDate(key: string | null): string {
  const m = key ? /^(\d{4})-(\d{2})-(\d{2})/.exec(key) : null;
  return m ? `${+m[3]} ${MONTHS[+m[2] - 1].toUpperCase()}` : "";
}

// ───────────────────────── shapes ─────────────────────────

export interface FieldbookState {
  /** Switched on for this neighbourhood by its moderators. */
  enabled: boolean;
  /** This member chose to hide it. */
  hidden: boolean;
  /** On, not hidden, and the viewer is a member rather than a guest. */
  active: boolean;
  isGuest: boolean;
}

export interface FieldbookCardData {
  catId: string;
  name: string;
  catState: "active" | "merged";
  mapHidden: boolean;
  /** Looked up at read time: null as soon as the photo is removed or held. */
  portraitPhotoId: string | null;
  portraitFocus: { x: number; y: number } | null;
  coat: string | null;
  markings: string | null;
  fact: string | null;
  story: string | null;
  met: boolean;
  metOn: string | null;
  stampId: string | null;
  /** Distinct local dates with approved help. */
  contributions: number;
  firstHelpedOn: string | null;
  lastHelpedOn: string | null;
  pending: number;
  stage: Stage;
  base: BaseMark;
}

export interface CardSummary {
  catId: string;
  name: string;
  stage: Stage;
  chapter: string | null;
  pending: number;
  celebrate: boolean;
}

export interface HelperTask {
  id: string;
  catId: string;
  catName: string;
  catActive: boolean;
  kind: TaskKind;
  title: string;
  detail: string | null;
  status: TaskStatus;
  assignedTo: string | null;
  assignedToName: string | null;
  claimedBy: string | null;
  claimedByName: string | null;
  claimedAt: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  closedAt: string | null;
}

export interface TaskSubmission {
  id: string;
  taskId: string;
  memberId: string;
  memberName: string;
  answer: string;
  occurredAt: string;
  submittedAt: string;
  status: SubmissionStatus;
  reviewerName: string | null;
  reviewedAt: string | null;
  reason: string | null;
}

/** What the viewer may do with a request right now. The database checks every one of these again. */
export function taskActions(task: Pick<HelperTask, "status" | "createdBy" | "assignedTo" | "claimedBy" | "catActive">, viewer: { id: string; isModerator: boolean }) {
  const mine = task.claimedBy === viewer.id;
  return {
    claim: task.status === "open" && task.catActive && task.createdBy !== viewer.id && (!task.assignedTo || task.assignedTo === viewer.id),
    release: task.status === "claimed" && (mine || viewer.isModerator),
    submit: task.status === "claimed" && mine,
    close: viewer.isModerator && (task.status === "open" || task.status === "claimed" || task.status === "submitted"),
    reopen: viewer.isModerator && task.catActive && (task.status === "done" || task.status === "closed"),
    /** Why the viewer cannot pick it up, when that needs saying. */
    blocked: task.status === "open" && task.createdBy === viewer.id
      ? "You asked for this, so a different neighbour needs to do it."
      : task.status === "open" && task.assignedTo && task.assignedTo !== viewer.id
        ? "This was asked of one particular neighbour."
        : null,
  };
}
