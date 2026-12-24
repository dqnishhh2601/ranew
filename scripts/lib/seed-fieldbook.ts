// Fieldbook part of the fictional Yishun demo. Called from seedDemo, inside its transaction, as the table owner.
//
// What it leaves behind (all made up, like the rest of the demo):
//   - Fieldbook switched on for the demo neighbourhood
//   - two requests about Kaya that Aisha did on two different past days, each confirmed by Mei
//     (so Aisha's Kaya card reads "A helping hand · Introduced": help from a distance, no sighting)
//   - one open request about Kaya, so a third confirmed day can complete that card during a demo
//   - a real weekly list: open requests about Mochi and Oreo, and one about Pepper that Chitra finished
//     this week with Mei's review; plus one request about Ginger posted after Monday, which shows as new
//   - no first-sighting stamp for anyone. Stamps only ever come from a member saving their own sighting.
//
// Every row is written with the same shape the api.* functions produce, including the event trail the
// weekly list is rebuilt from, so nothing here is special-cased anywhere in the app.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { weekWindow } from "../../src/lib/fieldbook";

export interface FieldbookSeedContext {
  nid: string;
  users: Record<string, string>;
  cats: Record<string, string>;
  now: Date;
}

type Kind = "profile_detail" | "care_check" | "duplicate_review";
interface SeedTask {
  cat: string; kind: Kind; title: string; detail: string | null; by: string; createdAt: Date;
  /** Picked up, and possibly answered and reviewed. Times must run forwards and never pass `now`. */
  work?: { member: string; claimedAt: Date; done?: { answer: string; occurredAt: Date; submittedAt: Date; reviewer: string; reviewedAt: Date } };
}

const DAY = 86_400_000;
const HOUR = 3_600_000;

export async function seedFieldbook(c: pg.Client, ctx: FieldbookSeedContext): Promise<void> {
  const { nid, users, cats, now } = ctx;
  for (const key of ["aisha", "chitra", "devi", "mei"]) if (!users[key]) throw new Error(`seedFieldbook: demo persona "${key}" is missing`);
  for (const key of ["kaya", "mochi", "oreo", "pepper", "ginger"]) if (!cats[key]) throw new Error(`seedFieldbook: demo cat "${key}" is missing`);

  const tz = (await c.query<{ time_zone: string; is_demo: boolean }>("select time_zone, is_demo from public.neighbourhoods where id = $1", [nid])).rows[0];
  if (!tz?.is_demo) throw new Error("seedFieldbook only writes to a demo neighbourhood");

  // Start clean, so calling it twice leaves one copy. (Answers, events and week rows go with their request.)
  await c.query("delete from public.fieldbook_weeks where neighbourhood_id = $1", [nid]);
  await c.query("delete from public.helper_tasks where neighbourhood_id = $1", [nid]);
  await c.query("update public.neighbourhoods set fieldbook_enabled = true where id = $1", [nid]);

  const { cutoff } = weekWindow(now, tz.time_zone);
  const ago = (days: number, hours = 0) => new Date(now.getTime() - days * DAY - hours * HOUR);
  const beforeWeek = (days: number, hours = 0) => new Date(cutoff.getTime() - days * DAY - hours * HOUR);
  /** A moment this week: a fraction of the way from Monday 00:00 to now, so it is never in the future. */
  const thisWeek = (fraction: number) => new Date(cutoff.getTime() + Math.floor((now.getTime() - cutoff.getTime()) * fraction));
  const weekHasBegun = now.getTime() - cutoff.getTime() > 60_000;

  const tasks: SeedTask[] = [
    // Aisha's two confirmed days with Kaya: well before this week, on two different local dates.
    {
      cat: "kaya", kind: "profile_detail", title: "Confirm Kaya's coat description from the photos", by: "devi", createdAt: ago(12),
      detail: "Look at the approved photos and say whether the coat and markings on the profile still match.",
      work: { member: "aisha", claimedAt: ago(10, 3), done: {
        answer: "The photos match the profile: calico, with an orange patch over one eye.",
        occurredAt: ago(10, 2), submittedAt: ago(10, 1), reviewer: "mei", reviewedAt: ago(10),
      } },
    },
    {
      cat: "kaya", kind: "profile_detail", title: "Check that both of Kaya's names are still in use", by: "devi", createdAt: ago(9),
      detail: "Read the recent care notes and say which names neighbours are using.",
      work: { member: "aisha", claimedAt: ago(8, 3), done: {
        answer: "Both names appear in notes from the last fortnight, so both are worth keeping.",
        occurredAt: ago(8, 2), submittedAt: ago(8, 1), reviewer: "mei", reviewedAt: ago(8),
      } },
    },
    // Open when the week began: these are the weekly list.
    {
      cat: "kaya", kind: "profile_detail", title: "Check Kaya's ear tip in recent photos", by: "devi", createdAt: beforeWeek(2),
      detail: "Sterilised is marked unknown on the profile. Look at the approved photos and say whether an ear tip is visible.",
    },
    {
      cat: "mochi", kind: "care_check", title: "Next time you see Mochi, note the ear tip", by: "mei", createdAt: beforeWeek(1, 6),
      detail: "Only if you happen to pass by. No need to go looking, and no need to get close.",
    },
    {
      cat: "oreo", kind: "duplicate_review", title: "Is Fluff the same cat as Oreo? Compare the notes", by: "devi", createdAt: beforeWeek(3),
      detail: "Two names are in use. Read the description and recent notes, and say whether they describe one cat.",
    },
    {
      cat: "pepper", kind: "profile_detail", title: "Check Pepper's markings against the photos", by: "devi", createdAt: beforeWeek(3, 4),
      detail: "The profile says white paws. Say whether the approved photos agree.",
      work: { member: "chitra", claimedAt: beforeWeek(0, 5), done: weekHasBegun ? {
        answer: "White paws on all four feet in every photo, as the profile says.",
        occurredAt: thisWeek(0.3), submittedAt: thisWeek(0.4), reviewer: "mei", reviewedAt: thisWeek(0.6),
      } : undefined },
    },
  ];
  // Posted after Monday 00:00: shown straight away as new, outside this week's list.
  if (weekHasBegun) {
    tasks.push({
      cat: "ginger", kind: "profile_detail", title: "Check Ginger's tail rings in the photos", by: "mei", createdAt: thisWeek(0.5),
      detail: "The profile mentions faint rings on the tail. Say whether the approved photos show them.",
    });
  }

  for (const t of tasks) {
    const done = t.work?.done;
    const status = done ? "done" : t.work ? "claimed" : "open";
    const id = (await c.query<{ id: string }>(
      `insert into public.helper_tasks (neighbourhood_id, cat_id, filed_cat_id, kind, title, detail, status, claimed_by, claimed_at, created_by, created_at, closed_at)
       values ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
      [nid, cats[t.cat], t.kind, t.title, t.detail, status, t.work ? users[t.work.member] : null, t.work?.claimedAt ?? null,
       users[t.by], t.createdAt, done?.reviewedAt ?? null],
    )).rows[0].id;
    const event = (action: string, actor: string, toStatus: string, at: Date, submission: string | null = null) =>
      c.query("insert into public.helper_task_events (task_id, neighbourhood_id, submission_id, actor_id, action, to_status, at) values ($1, $2, $3, $4, $5, $6, $7)",
        [id, nid, submission, users[actor], action, toStatus, at]);
    await event("created", t.by, "open", t.createdAt);
    if (!t.work) continue;
    await event("claimed", t.work.member, "claimed", t.work.claimedAt);
    if (!done) continue;
    const sid = (await c.query<{ id: string }>(
      `insert into public.helper_task_submissions (task_id, neighbourhood_id, member_id, client_request_id, answer, occurred_at, submitted_at, status, reviewer_id, reviewed_at)
       values ($1, $2, $3, $4, $5, $6, $7, 'approved', $8, $9) returning id`,
      [id, nid, users[t.work.member], randomUUID(), done.answer, done.occurredAt, done.submittedAt, users[done.reviewer], done.reviewedAt],
    )).rows[0].id;
    await event("submitted", t.work.member, "submitted", done.submittedAt, sid);
    await event("approved", done.reviewer, "done", done.reviewedAt, sid);
  }

  // Freeze this week's list from the trail above, exactly as the first visit of the week would.
  await c.query("select app.fb_week_ensure($1, $2)", [nid, now]);
}
