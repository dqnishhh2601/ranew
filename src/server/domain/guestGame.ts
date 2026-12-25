// The guest game: thin readers and callers over db/migrations/0010_guest_game.sql.
// Every function here must run as a live guest; the database refuses a member, a moderator or an expired guest.
// Cards, stages and credits are derived in the database. Nothing in this file takes a stage from its caller,
// and the only thing it passes in about an answer is whether the server's own key judged it right.
import type { FieldbookCardData, Stage } from "@/lib/fieldbook";
import type { GuestStory, GuestTaskCat, GuestTaskSeq, GuestTaskUnavailable } from "@/lib/guestGame";
import type { Tx } from "../db";
import { toCard, type CardRow } from "./fieldbook";

/** The guest's collection: one card per demo cat they have logged a sighting of. */
export async function guestCards(tx: Tx): Promise<FieldbookCardData[]> {
  return (await tx.rows<CardRow>("select * from api.guest_cards(null)")).map(toCard);
}

/** One demo cat's card for this guest. A 'browse' card when it has not been met; null when the cat is not a demo cat. */
export async function guestCard(tx: Tx, catId: string): Promise<FieldbookCardData | null> {
  const r = await tx.one<CardRow>("select * from api.guest_cards($1)", [catId]);
  return r ? toCard(r) : null;
}

type StoryJson = { day: number; cards: number; credits_today: number; credits: number; can_advance: boolean; max_day: number; expires_at: string | null };

export async function guestStory(tx: Tx): Promise<GuestStory> {
  const r = await tx.one<{ s: StoryJson }>("select api.guest_story() as s");
  const s = r!.s;
  return {
    day: Number(s.day), cards: Number(s.cards), creditsToday: Number(s.credits_today), credits: Number(s.credits),
    canAdvance: !!s.can_advance, maxDay: Number(s.max_day), expiresAt: s.expires_at ? new Date(s.expires_at).toISOString() : null,
  };
}

/**
 * Call after a guest's practice save, in the same transaction, with the ids of the rows just written.
 * Returns the cats whose card those rows earned (normally none or one). The card was created by a database
 * trigger; this only reads it. A retry with the same request returns the same answer.
 * It runs inside a savepoint and answers [] if anything goes wrong, so the save it follows can never be lost to it.
 */
export async function guestNewCards(tx: Tx, logIds: string[]): Promise<{ catId: string; name: string }[]> {
  if (!logIds.length) return [];
  await tx.exec("savepoint guest_new_cards");
  try {
    const rows = await tx.rows<{ cat_id: string; name: string }>("select * from api.guest_new_cards($1::uuid[])", [logIds]);
    await tx.exec("release savepoint guest_new_cards");
    return rows.map((r) => ({ catId: r.cat_id, name: r.name }));
  } catch {
    await tx.exec("rollback to savepoint guest_new_cards");
    return [];
  }
}

export interface GuestTaskOpen {
  /** The next task for this cat (completed tasks + 1, at most 3). */
  seq: GuestTaskSeq;
  storyDay: number;
  available: boolean;
  reason: GuestTaskUnavailable | null;
  /** Names the task that can be answered now; null when none can. */
  key: string | null;
}

export async function guestTaskOpen(tx: Tx, catId: string): Promise<GuestTaskOpen> {
  const r = await tx.one<{ o: { seq: number; story_day: number; available: boolean; reason: GuestTaskUnavailable | null; key: string | null } }>(
    "select api.guest_task_open($1) as o", [catId]);
  const o = r!.o;
  return { seq: Number(o.seq) as GuestTaskSeq, storyDay: Number(o.story_day), available: !!o.available, reason: o.reason ?? null, key: o.key ?? null };
}

export interface GuestTaskAttempt {
  /** True only for the one call that completed the task. */
  credited: boolean;
  seq: GuestTaskSeq;
  stage: Stage;
  attempts: number;
  /** The same right answer had already been recorded (double tap, retry or a second tab). */
  already: boolean;
}

/**
 * Record one answer. `correct` must come from the server's own answer key (src/server/game/guestTasks.ts),
 * never from the browser. The database re-checks that the task is the current one, that the guest holds the
 * card, and that no task for this cat was already completed on this story day.
 */
export async function guestTaskAttempt(tx: Tx, input: { catId: string; key: string; correct: boolean }): Promise<GuestTaskAttempt> {
  const r = await tx.one<{ a: { credited: boolean; seq: number; stage: Stage; attempts: number; already: boolean } }>(
    "select api.guest_task_attempt($1, $2, $3) as a", [input.catId, input.key, input.correct]);
  const a = r!.a;
  return { credited: !!a.credited, seq: Number(a.seq) as GuestTaskSeq, stage: a.stage, attempts: Number(a.attempts), already: !!a.already };
}

/** Move to the next simulated story day if a task was completed on this one. Returns the day the guest is on afterwards. */
export async function guestNextDay(tx: Tx): Promise<number> {
  const r = await tx.one<{ d: number }>("select api.guest_next_day() as d");
  return Number(r!.d);
}

/** Start the walkthrough again: this guest's tasks, cards, story and practice logs, and nobody else's. */
export async function guestReset(tx: Tx): Promise<void> {
  await tx.exec("select api.guest_reset()");
}

/** The facts a task is written from. Read under row level security, so only a cat of the guest's demo neighbourhood is found. */
export async function guestTaskCat(tx: Tx, catId: string): Promise<GuestTaskCat | null> {
  return tx.one<GuestTaskCat>("select c.id, c.name, c.markings from public.cats c where c.id = $1 and c.state = 'active'", [catId]);
}
