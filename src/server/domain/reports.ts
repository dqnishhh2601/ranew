// Confidential reports. Row-level security decides who can read what; this module only shapes the data.
// The reporter and same-neighbourhood moderators see the narrative; only those who are ALSO verified
// caretakers receive the precise location (for everyone else the query simply returns no row).
import { AppError } from "@/lib/errors";
import type { CheckOutcome, ReportCheck, ReportStatus, ReportType, Urgency } from "@/lib/types";
import type { Tx } from "../db";

export interface ReportInput {
  requestId: string;
  type: ReportType;
  catId: string | null;
  original: string;
  reviewed: string;
  descriptionSource: "original" | "helper" | "helper_edited" | "template";
  observedAt: Date | null;
  zoneId: string | null;
  urgency: Urgency;
  preciseLocation: string | null;
  evidenceIds: string[];
}

/** Submit once per request id: a retry returns the same report instead of creating another. */
export async function submitReport(tx: Tx, r: ReportInput): Promise<{ id: string; created: boolean }> {
  const existing = await tx.one<{ id: string }>("select id from public.reports where reporter_id = app.uid() and client_request_id = $1", [r.requestId]);
  if (existing) return { id: existing.id, created: false };
  const row = await tx.one<{ id: string }>(
    `insert into public.reports (neighbourhood_id, reporter_id, cat_id, type, original_observation, reviewed_description,
                                 description_source, observed_at, zone_id, urgency, client_request_id)
     values (app.nid(), app.uid(), $1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [r.catId, r.type, r.original.trim(), r.reviewed.trim(), r.descriptionSource, r.observedAt, r.zoneId, r.urgency, r.requestId],
  );
  if (!row) throw new AppError("invalid", "That report couldn't be saved.");
  if (r.preciseLocation?.trim()) {
    await tx.exec("insert into public.report_locations (report_id, neighbourhood_id, precise_location) values ($1, app.nid(), $2)", [row.id, r.preciseLocation.trim()]);
  }
  if (r.evidenceIds.length) {
    const n = await tx.exec("update public.report_evidence set report_id = $1 where id = any($2) and uploader_id = app.uid() and report_id is null", [row.id, r.evidenceIds.slice(0, 3)]);
    if (n !== Math.min(r.evidenceIds.length, 3)) throw new AppError("invalid", "One of the attached photos has expired. Remove it and attach it again.");
  }
  await tx.exec("select api.track('report_submitted')");
  return { id: row.id, created: true };
}

export interface ReportSummary {
  id: string; type: ReportType; urgency: Urgency; status: ReportStatus; submittedAt: string; statusChangedAt: string;
  catName: string | null; zoneName: string | null; excerpt: string; updates: number; mine: boolean; version: number;
  /** sent by a visitor with no account; the database decides this, not the browser */
  fromGuest: boolean;
  /** only ever set on a guest's report: whether a caretaker has taken it and what they found */
  check: ReportCheck;
}

type SumRow = {
  id: string; type: ReportType; urgency: Urgency; status: ReportStatus; submitted_at: Date; status_changed_at: Date; cat_name: string | null; zone_name: string | null; excerpt: string; updates: number; mine: boolean; version: number;
  from_guest: boolean; check_mine: boolean; check_name: string | null; check_taken_at: Date | null; check_outcome: CheckOutcome | null; check_done_at: Date | null;
};
const SUMMARY = `
  select r.id, r.type, r.urgency, r.status, r.submitted_at, r.status_changed_at, c.name as cat_name, z.name as zone_name,
         left(r.reviewed_description, 140) as excerpt, r.version, coalesce(r.reporter_id = app.uid(), false) as mine,
         (select count(*) from public.report_updates u where u.report_id = r.id)::int as updates,
         r.from_guest, coalesce(r.check_by = app.uid(), false) as check_mine, r.check_taken_at, r.check_outcome, r.check_done_at,
         -- the caretaker is named to other caretakers and moderators, never to the guest who reported
         case when r.check_by is not null and not app.is_guest() then coalesce(cp.display_name, 'A caretaker') end as check_name
    from public.reports r
    left join public.cats c on c.id = r.cat_id
    left join public.zones z on z.id = r.zone_id
    left join public.profiles cp on cp.user_id = r.check_by`;
const toSummary = (r: SumRow): ReportSummary => ({
  id: r.id, type: r.type, urgency: r.urgency, status: r.status, submittedAt: r.submitted_at.toISOString(), statusChangedAt: r.status_changed_at.toISOString(),
  catName: r.cat_name, zoneName: r.zone_name, excerpt: r.excerpt, updates: r.updates, mine: r.mine, version: r.version,
  fromGuest: r.from_guest,
  check: {
    state: r.check_done_at ? "done" : r.check_taken_at ? "taken" : "open", byMe: r.check_mine, byName: r.check_name,
    outcome: r.check_outcome, at: (r.check_done_at ?? r.check_taken_at)?.toISOString() ?? null,
  },
});

export async function myReports(tx: Tx): Promise<ReportSummary[]> {
  return (await tx.rows<SumRow>(`${SUMMARY} where r.reporter_id = app.uid() order by r.submitted_at desc limit 50`)).map(toSummary);
}

/** Moderator queue for the caller's neighbourhood: open work first, urgent first, oldest first. */
export async function reportQueue(tx: Tx): Promise<ReportSummary[]> {
  await tx.exec("select api.require_moderator()");
  return (await tx.rows<SumRow>(
    `${SUMMARY} where r.neighbourhood_id = app.nid()
      order by array_position(array['new','reviewing','referred','closed'], r.status),
               array_position(array['urgent','normal','low'], r.urgency), r.submitted_at
      limit 200`,
  )).map(toSummary);
}

/**
 * Reports from visitors that this neighbourhood's verified caretakers can answer: every guest report except
 * "possible abuse", which stays with moderators. Row-level security returns nothing to anyone else, so an
 * unverified member or a guest gets an empty list rather than an error. Waiting first, urgent first, oldest first.
 */
export async function guestReportsToAnswer(tx: Tx): Promise<(ReportSummary & { text: string; observedAt: string | null; catId: string | null })[]> {
  const rows = await tx.rows<SumRow & { reviewed_description: string; observed_at: Date | null; cat_id: string | null }>(
    `${SUMMARY.replace("r.version,", "r.version, r.reviewed_description, r.observed_at, r.cat_id,")}
      where r.from_guest and r.type <> 'possible_abuse' and r.neighbourhood_id = app.nid() and not app.is_guest()
        and (r.status <> 'closed' or r.status_changed_at > now() - interval '14 days')
      order by (r.status = 'closed'), (r.check_done_at is not null), (r.check_by is not null),
               array_position(array['urgent','normal','low'], r.urgency), r.submitted_at
      limit 100`,
  );
  return rows.map((r) => ({ ...toSummary(r), text: r.reviewed_description, observedAt: r.observed_at?.toISOString() ?? null, catId: r.cat_id }));
}

/** How many guest reports nobody has taken yet. Zero for anyone who may not read them. */
export async function guestReportsWaiting(tx: Tx): Promise<number> {
  const r = await tx.one<{ n: number }>(
    `select count(*)::int as n from public.reports r
      where r.from_guest and r.type <> 'possible_abuse' and r.neighbourhood_id = app.nid() and not app.is_guest()
        and r.status <> 'closed' and r.check_by is null and r.check_done_at is null`,
  );
  return r?.n ?? 0;
}

/** A verified caretaker takes a guest's report, gives it back, or records what they found. The database checks everything. */
export async function checkReport(tx: Tx, id: string, action: "take" | "release" | "done", outcome: CheckOutcome | null): Promise<number> {
  const r = await tx.one<{ v: number }>("select api.report_check($1, $2, $3) as v", [id, action, outcome]);
  return r!.v;
}

export interface ReportDetail extends ReportSummary {
  original: string; reviewed: string; descriptionSource: string; observedAt: string | null; catId: string | null;
  /** null when the caller may not see it (not verified) or none was given; `locationHidden` tells the two apart */
  preciseLocation: string | null;
  locationHidden: boolean;
  evidence: string[];
  updates_list: { body: string; at: string }[];
  /** moderators only */
  history: { from: string | null; to: string; reason: string; actor: string; at: string }[];
  notes: { body: string; author: string; at: string }[];
  viewerIsModerator: boolean;
}

export async function getReport(tx: Tx, id: string): Promise<ReportDetail | null> {
  const r = await tx.one<SumRow & { original_observation: string; reviewed_description: string; description_source: string; observed_at: Date | null; cat_id: string | null }>(
    `${SUMMARY.replace("r.version,", "r.version, r.original_observation, r.reviewed_description, r.description_source, r.observed_at, r.cat_id,")} where r.id = $1`, [id],
  );
  if (!r) return null; // not yours, not your neighbourhood's, or not there — indistinguishable on purpose
  const me = await tx.one<{ mod: boolean; verified: boolean }>("select app.is_mod() as mod, app.is_verified() as verified");
  const loc = await tx.one<{ precise_location: string }>("select precise_location from public.report_locations where report_id = $1", [id]);
  const evidence = await tx.rows<{ id: string }>("select id from public.report_evidence where report_id = $1 order by created_at", [id]);
  const updates = await tx.rows<{ body: string; at: Date }>("select body, at from public.report_updates where report_id = $1 order by at", [id]);
  const history = me?.mod
    ? await tx.rows<{ from_status: string | null; to_status: string; reason: string; actor: string; at: Date }>(
        `select h.from_status, h.to_status, h.reason, coalesce(p.display_name, 'A neighbour') as actor, h.at
           from public.report_status_history h left join public.profiles p on p.user_id = h.actor_id where h.report_id = $1 order by h.at`, [id])
    : [];
  const notes = me?.mod
    ? await tx.rows<{ body: string; author: string; at: Date }>(
        `select n.body, coalesce(p.display_name, 'A moderator') as author, n.at
           from public.report_notes n left join public.profiles p on p.user_id = n.author_id where n.report_id = $1 order by n.at`, [id])
    : [];
  return {
    ...toSummary(r), original: r.original_observation, reviewed: r.reviewed_description, descriptionSource: r.description_source,
    observedAt: r.observed_at?.toISOString() ?? null, catId: r.cat_id,
    preciseLocation: loc?.precise_location ?? null, locationHidden: !loc && !me?.verified,
    evidence: evidence.map((e) => e.id),
    updates_list: updates.map((u) => ({ body: u.body, at: u.at.toISOString() })),
    history: history.map((h) => ({ from: h.from_status, to: h.to_status, reason: h.reason, actor: h.actor, at: h.at.toISOString() })),
    notes: notes.map((n) => ({ body: n.body, author: n.author, at: n.at.toISOString() })),
    viewerIsModerator: !!me?.mod,
  };
}

export async function transitionReport(tx: Tx, id: string, to: ReportStatus, reason: string, expectedVersion: number, referralConfirmed: boolean): Promise<number> {
  const r = await tx.one<{ v: number }>("select api.report_transition($1, $2, $3, $4, $5) as v", [id, to, reason, expectedVersion, referralConfirmed]);
  return r!.v;
}
