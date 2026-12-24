// The single status engine. Map, List, Cats, profiles and the summary all derive "Needs help" from here.
// These are coordination prompts for neighbours — not veterinary advice. A missing log never proves a cat
// is hungry, lost or unwell; it only says nobody has recorded something yet.
import { localParts, startOfLocalDay } from "./time";

export type Reason = "follow_up_open" | "not_seen" | "no_feed_today";
export type Status = "needs_care" | "not_seen" | "ok";

export interface CatFacts {
  /** Latest valid (not voided, not in the future) Fed event. */
  lastFedAt: Date | null;
  /** Latest valid event that was a Seen log or carried an explicit direct sighting. */
  lastSeenAt: Date | null;
  /** Open or claimed care follow-ups. A claim is not a completed action, so claimed still counts. */
  openFollowUps: number;
}

export interface StatusConfig {
  timeZone: string;
  /** Hours without a confirmed sighting before a cat needs a check (default 72). */
  notSeenHours: number;
  /** Local hour after which "no feed logged today" becomes a prompt. Before it, it is only information. Default noon. */
  feedCheckHour?: number;
}

export const DEFAULT_FEED_CHECK_HOUR = 12;

export interface CatStatus {
  /** Legacy three-way status, kept for filters and old links. */
  status: Status;
  /** True when at least one reason applies. The one predicate behind every "Needs help" count, ring and filter. */
  needsHelp: boolean;
  /** Reasons this cat needs help, most important first. Each cat is counted once however many apply. */
  reasons: Reason[];
  /** Facts worth showing that are not (yet) a prompt — today: no feed logged, before the check hour. */
  notes: Reason[];
  /** Whole days since the last confirmed sighting, or null when no sighting was ever recorded. */
  daysSinceSeen: number | null;
  fedToday: boolean;
}

// Priority: open welfare follow-up, then overdue sighting, then overdue feeding check.
export const REASON_ORDER: Reason[] = ["follow_up_open", "not_seen", "no_feed_today"];

export function computeStatus(facts: CatFacts, now: Date, cfg: StatusConfig): CatStatus {
  const valid = (d: Date | null) => (d && d.getTime() <= now.getTime() ? d : null);
  const lastFed = valid(facts.lastFedAt);
  const lastSeen = valid(facts.lastSeenAt);
  const dayStart = startOfLocalDay(now, cfg.timeZone);

  const fedToday = !!lastFed && lastFed.getTime() >= dayStart.getTime();
  const sinceSeenMs = lastSeen ? now.getTime() - lastSeen.getTime() : null;
  const overdue = sinceSeenMs === null || sinceSeenMs > cfg.notSeenHours * 3_600_000;
  const feedCheckDue = localParts(now, cfg.timeZone).h >= (cfg.feedCheckHour ?? DEFAULT_FEED_CHECK_HOUR);

  const reasons: Reason[] = [];
  const notes: Reason[] = [];
  if (facts.openFollowUps > 0) reasons.push("follow_up_open");
  if (overdue) reasons.push("not_seen");
  if (!fedToday) (feedCheckDue ? reasons : notes).push("no_feed_today");

  const primary = reasons[0];
  const status: Status = !primary ? "ok" : primary === "not_seen" ? "not_seen" : "needs_care";
  return {
    status,
    needsHelp: reasons.length > 0,
    reasons,
    notes,
    daysSinceSeen: sinceSeenMs === null ? null : Math.floor(sinceSeenMs / 86_400_000),
    fedToday,
  };
}

export interface StatusSummary {
  totalCats: number;
  /** Distinct cats with at least one reason. Never the sum of the per-reason counts. */
  attention: number;
  ok: number;
  /** Cats per reason. A cat with two reasons is counted under each, so these can overlap. */
  byReason: Record<Reason, number>;
}

export function summarise(statuses: CatStatus[]): StatusSummary {
  const byReason: Record<Reason, number> = { follow_up_open: 0, not_seen: 0, no_feed_today: 0 };
  let attention = 0;
  for (const s of statuses) {
    if (s.reasons.length) attention++;
    for (const r of s.reasons) byReason[r]++;
  }
  return { totalCats: statuses.length, attention, ok: statuses.length - attention, byReason };
}

export const STATUS_LABEL: Record<Status, string> = { ok: "No prompts", needs_care: "Needs help", not_seen: "Needs help" };

/** Plain observations. Nothing here says a cat is hungry, missing or ill. */
export function reasonText(reason: Reason, s: CatStatus, notSeenHours = 72): string {
  if (reason === "follow_up_open") return "Check requested";
  if (reason === "no_feed_today") return "No feed logged today";
  if (s.daysSinceSeen === null) return "No sighting yet";
  if (s.daysSinceSeen >= 1) return `Last seen ${s.daysSinceSeen} day${s.daysSinceSeen === 1 ? "" : "s"} ago`;
  return `Not seen in ${notSeenHours} h`;
}

/** The one short line shown for a cat: its most important reason, else a note, else nothing. */
export function headline(s: CatStatus, notSeenHours = 72): string | null {
  const r = s.reasons[0] ?? s.notes[0];
  return r ? reasonText(r, s, notSeenHours) : null;
}

/** "2 cats need a check" — the collapsed-sheet line, from real counts only. */
export function needsHelpLine(count: number): string {
  if (count === 0) return "No cats need a check right now";
  return `${count} cat${count === 1 ? " needs" : "s need"} a check`;
}

/** Sort key: most urgent first, then name. */
export function attentionRank(s: CatStatus): number {
  if (!s.reasons.length) return 99;
  return REASON_ORDER.indexOf(s.reasons[0]) * 10 - Math.min(s.reasons.length, 9);
}
