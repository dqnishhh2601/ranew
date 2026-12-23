import { AppError } from "@/lib/errors";
import type { FollowUpCategory, FollowUpItem } from "@/lib/types";
import type { Tx } from "../db";

type Row = {
  id: string; cat_id: string; cat_name: string; category: FollowUpCategory; note: string | null; state: FollowUpItem["state"];
  assignee_id: string | null; assignee_name: string | null; created_by_name: string | null; created_at: Date; claimed_at: Date | null;
  resolved_at: Date | null; resolved_by_name: string | null; resolution: string | null; version: number;
};

const SELECT = `
  select f.id, f.cat_id, c.name as cat_name, f.category, f.note, f.state, f.assignee_id, a.display_name as assignee_name,
         cb.display_name as created_by_name, f.created_at, f.claimed_at, f.resolved_at, rb.display_name as resolved_by_name,
         f.resolution, f.version
    from public.follow_ups f
    join public.cats c on c.id = f.cat_id
    left join public.profiles a on a.user_id = f.assignee_id
    left join public.profiles cb on cb.user_id = f.created_by
    left join public.profiles rb on rb.user_id = f.resolved_by`;

const toItem = (r: Row): FollowUpItem => ({
  id: r.id, catId: r.cat_id, catName: r.cat_name, category: r.category, note: r.note, state: r.state,
  assigneeId: r.assignee_id, assigneeName: r.assignee_name, createdByName: r.created_by_name ?? "A neighbour",
  createdAt: r.created_at.toISOString(), claimedAt: r.claimed_at?.toISOString() ?? null,
  resolvedAt: r.resolved_at?.toISOString() ?? null, resolvedByName: r.resolved_by_name, resolution: r.resolution, version: r.version,
});

export async function openFollowUps(tx: Tx): Promise<FollowUpItem[]> {
  return (await tx.rows<Row>(`${SELECT} where f.state <> 'resolved' and c.state = 'active' order by f.created_at`)).map(toItem);
}

export async function catFollowUps(tx: Tx, catId: string): Promise<FollowUpItem[]> {
  return (
    await tx.rows<Row>(
      `${SELECT} where f.cat_id = $1 order by (f.state = 'resolved'), coalesce(f.resolved_at, f.created_at) desc limit 20`,
      [catId],
    )
  ).map(toItem);
}

export async function getFollowUp(tx: Tx, id: string): Promise<FollowUpItem | null> {
  const r = await tx.one<Row>(`${SELECT} where f.id = $1`, [id]);
  return r ? toItem(r) : null;
}

/**
 * Open a safe, shared follow-up. This is a coordination note ("someone please look"), never a diagnosis
 * and never a confidential report. Logging a feed does not resolve it.
 */
export async function openFollowUp(tx: Tx, input: { catId: string; category: FollowUpCategory; note?: string | null; originLogId?: string | null }): Promise<string> {
  const r = await tx.one<{ id: string }>(
    `insert into public.follow_ups (neighbourhood_id, cat_id, category, origin_log_id, note, created_by)
     values (app.nid(), $1, $2, $3, $4, app.uid()) returning id`,
    [input.catId, input.category, input.originLogId ?? null, input.note?.trim() || null],
  );
  return r!.id;
}

export type FollowUpAction = "claim" | "release" | "resolve" | "reopen";

export async function actOnFollowUp(tx: Tx, id: string, action: FollowUpAction, text?: string | null): Promise<void> {
  if (action === "resolve" && (text?.trim().length ?? 0) < 3) throw new AppError("invalid", "Describe what you observed before resolving.");
  await tx.exec("select api.follow_up_act($1, $2, $3)", [id, action, text ?? null]);
}

export interface FollowUpEvent { action: string; actorName: string; note: string | null; at: string }

export async function followUpEvents(tx: Tx, id: string): Promise<FollowUpEvent[]> {
  const rows = await tx.rows<{ action: string; name: string | null; note: string | null; at: Date }>(
    `select e.action, p.display_name as name, e.note, e.at
       from public.follow_up_events e left join public.profiles p on p.user_id = e.actor_id
      where e.follow_up_id = $1 order by e.at`,
    [id],
  );
  return rows.map((r) => ({ action: r.action, actorName: r.name ?? "A neighbour", note: r.note, at: r.at.toISOString() }));
}
