// Moderator tools for the caller's own neighbourhood. Every write goes through an api.* function that
// re-checks the moderator role, blocks self-approval and writes an audit event.
import type { Tx } from "../db";

export interface VerificationRequest { id: string; userId: string; name: string; note: string | null; createdAt: string; mine: boolean }
export async function pendingVerifications(tx: Tx): Promise<VerificationRequest[]> {
  const rows = await tx.rows<{ id: string; user_id: string; name: string; note: string | null; created_at: Date; mine: boolean }>(
    `select v.id, v.user_id, coalesce(p.display_name, 'A neighbour') as name, v.note, v.created_at, v.user_id = app.uid() as mine
       from public.verification_requests v left join public.profiles p on p.user_id = v.user_id
      where v.status = 'pending' and v.neighbourhood_id = app.nid() order by v.created_at`,
  );
  return rows.map((r) => ({ id: r.id, userId: r.user_id, name: r.name, note: r.note, createdAt: r.created_at.toISOString(), mine: r.mine }));
}

export interface MemberRow { membershipId: string; name: string; role: string; verification: string; me: boolean }
export async function members(tx: Tx): Promise<MemberRow[]> {
  const rows = await tx.rows<{ id: string; name: string; role: string; verification: string; me: boolean }>(
    `select m.id, coalesce(p.display_name, 'A neighbour') as name, m.role, m.verification, m.user_id = app.uid() as me
       from public.memberships m left join public.profiles p on p.user_id = m.user_id
      where m.status = 'active' and m.neighbourhood_id = app.nid() order by p.display_name`,
  );
  return rows.map((r) => ({ membershipId: r.id, name: r.name, role: r.role, verification: r.verification, me: r.me }));
}

export interface AuditRow { action: string; actor: string; at: string; subjectType: string }
export async function recentAudit(tx: Tx, limit = 25): Promise<AuditRow[]> {
  const rows = await tx.rows<{ action: string; actor: string; at: Date; subject_type: string }>(
    `select a.action, coalesce(p.display_name, 'System') as actor, a.at, a.subject_type
       from public.audit_events a left join public.profiles p on p.user_id = a.actor_id
      where a.neighbourhood_id = app.nid() order by a.at desc limit $1`, [limit],
  );
  return rows.map((r) => ({ action: r.action, actor: r.actor, at: r.at.toISOString(), subjectType: r.subject_type }));
}

export interface MergePreview { care_logs: number; photos: number; follow_ups: number }
export async function mergePreview(tx: Tx, source: string, target: string): Promise<MergePreview> {
  const r = await tx.one<{ p: MergePreview }>("select api.merge_preview($1, $2) as p", [source, target]);
  return r!.p;
}

export type MergeChoices = Partial<Record<"name" | "zone_id" | "coat" | "markings" | "age" | "sterilised" | "bio" | "portrait" | "location", "source" | "target">>;
export async function mergeCats(tx: Tx, source: string, target: string, choices: MergeChoices, sourceVersion: number, targetVersion: number): Promise<string> {
  const r = await tx.one<{ id: string }>("select api.merge_cats($1, $2, $3, $4, $5) as id", [source, target, JSON.stringify(choices), sourceVersion, targetVersion]);
  return r!.id;
}

export async function metrics(tx: Tx): Promise<{ name: string; events: number; people: number }[]> {
  const rows = await tx.rows<{ name: string; events: string; people: string }>("select name, events, people from api.metrics_summary(30)");
  return rows.map((r) => ({ name: r.name, events: Number(r.events), people: Number(r.people) }));
}
