// The single status engine. Every screen (Home, Cats, profile, summary) derives status from here.
// These are coordination signals for neighbours — not veterinary advice, and a missing log never proves hunger.
import { startOfLocalDay } from "./time";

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
  /** Hours without a confirmed sighting before a cat shows as Not seen (demo default 72). */
  notSeenHours: number;
}

export interface CatStatus {
  status: Status;
  /** All applicable reasons, most important first. */
  reasons: Reason[];
  /** Whole days since the last confirmed sighting, or null when no sighting was ever recorded. */
  daysSinceSeen: number | null;
  fedToday: boolean;
}

// Priority: open welfare follow-up, then overdue sighting, then missing feeding record.
export const REASON_ORDER: Reason[] = ["follow_up_open", "not_seen", "no_feed_today"];

export function computeStatus(facts: CatFacts, now: Date, cfg: StatusConfig): CatStatus {
  const valid = (d: Date | null) => (d && d.getTime() <= now.getTime() ? d : null);
  const lastFed = valid(facts.lastFedAt);
  const lastSeen = valid(facts.lastSeenAt);
  const dayStart = startOfLocalDay(now, cfg.timeZone);

  const fedToday = !!lastFed && lastFed.getTime() >= dayStart.getTime();
  const sinceSeenMs = lastSeen ? now.getTime() - lastSeen.getTime() : null;
  const overdue = sinceSeenMs === null || sinceSeenMs > cfg.notSeenHours * 3_600_000;

  const reasons: Reason[] = [];
  if (facts.openFollowUps > 0) reasons.push("follow_up_open");
  if (overdue) reasons.push("not_seen");
  if (!fedToday) reasons.push("no_feed_today");

  const primary = reasons[0];
  const status: Status = !primary ? "ok" : primary === "not_seen" ? "not_seen" : "needs_care";
  return {
    status,
    reasons,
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

export const STATUS_LABEL: Record<Status, string> = { ok: "OK", needs_care: "Needs care", not_seen: "Not seen" };

/** Honest, non-alarming wording for each reason. */
export function reasonText(reason: Reason, s: CatStatus, notSeenHours: number): string {
  if (reason === "follow_up_open") return "Open follow-up";
  if (reason === "no_feed_today") return "No feeding logged today";
  if (s.daysSinceSeen === null) return "No sighting recorded";
  if (s.daysSinceSeen >= 1) return `Not seen for ${s.daysSinceSeen} day${s.daysSinceSeen === 1 ? "" : "s"}`;
  return `Not seen in ${notSeenHours} h`;
}

/** Sort key: most urgent first, then name. */
export function attentionRank(s: CatStatus): number {
  if (!s.reasons.length) return 99;
  return REASON_ORDER.indexOf(s.reasons[0]) * 10 - Math.min(s.reasons.length, 9);
}
