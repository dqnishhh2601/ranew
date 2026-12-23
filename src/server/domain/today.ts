// Everything Home needs, from one status engine and one snapshot query.
import { attentionRank, computeStatus, summarise, type CatStatus, type StatusSummary } from "@/lib/status";
import type { CareLogItem, CatSnapshot, FollowUpItem } from "@/lib/types";
import type { Tx } from "../db";
import { listCats } from "./cats";
import { openFollowUps } from "./followups";
import { recentActivity, revision } from "./logs";

export interface CatWithStatus extends CatSnapshot {
  status: CatStatus;
}

export interface Today {
  cats: CatWithStatus[];
  attention: CatWithStatus[];
  summary: StatusSummary;
  followUps: FollowUpItem[];
  activity: CareLogItem[];
  revision: number;
}

export function withStatus(cats: CatSnapshot[], now: Date, cfg: { timeZone: string; notSeenHours: number }): CatWithStatus[] {
  return cats.map((c) => ({
    ...c,
    status: computeStatus(
      { lastFedAt: c.lastFedAt ? new Date(c.lastFedAt) : null, lastSeenAt: c.lastSeenAt ? new Date(c.lastSeenAt) : null, openFollowUps: c.openFollowUps },
      now,
      cfg,
    ),
  }));
}

export async function loadToday(tx: Tx, now: Date, cfg: { timeZone: string; notSeenHours: number }): Promise<Today> {
  const cats = withStatus(await listCats(tx, now), now, cfg);
  const attention = cats
    .filter((c) => c.status.reasons.length)
    .sort((a, b) => attentionRank(a.status) - attentionRank(b.status) || a.name.localeCompare(b.name));
  return {
    cats,
    attention,
    summary: summarise(cats.map((c) => c.status)),
    followUps: await openFollowUps(tx),
    activity: await recentActivity(tx, now, 12),
    revision: (await revision(tx)) ?? 0,
  };
}
