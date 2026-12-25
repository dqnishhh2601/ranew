"use server";
// Server actions for the guest game. Each one re-checks the session and refuses anyone who is not a guest;
// the database then refuses again. Whether an answer is right is decided here, from the server's own key
// (src/server/game/guestTasks.ts). Nothing here accepts a stage, a credit or a verdict from the browser.
import { z } from "zod";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import type { FieldbookCardData } from "@/lib/fieldbook";
import {
  GUEST_TASK_UNAVAILABLE_LINE, guestTogether, parseGuestTaskKey,
  type GuestStory, type GuestTaskResult, type GuestTaskUnavailable, type GuestTaskView, type GuestTogether,
} from "@/lib/guestGame";
import type { Tx } from "@/server/db";
import { guestCards, guestNextDay, guestReset, guestStory, guestTaskAttempt, guestTaskCat, guestTaskOpen } from "@/server/domain/guestGame";
import { features } from "@/server/features";
import { buildGuestTask, checkGuestTask, simulatedReview } from "@/server/game/guestTasks";
import { asReader } from "@/web/session";

const uuid = z.uuid();
const answer = z.object({
  catId: uuid,
  /** The `key` of the task view being answered. */
  key: z.string().max(60),
  /** The `id` of the chosen option. */
  optionId: z.string().max(8),
});
export type GuestAnswerInput = z.input<typeof answer>;

function parse<T>(schema: z.ZodType<T>, input: unknown, message = "Some of those details aren't valid. Check and try again."): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new AppError("invalid", message);
  return r.data;
}

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    return fail(e);
  }
}

/** Guests only, and only while the game is switched on. A member is refused here and again by the database. */
function asGuest<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return asReader((tx, viewer) => {
    if (!viewer.isGuest) throw new AppError("forbidden", "This is part of the guest demo.");
    if (!features().fieldbook) throw new AppError("forbidden", "The game is switched off here.");
    return fn(tx);
  });
}

export type GuestTaskViewResult = GuestTaskView | { unavailable: GuestTaskUnavailable; message: string };

/** The next task for one of the guest's cards, without its answer, or why there is none to do right now. */
export async function guestTaskViewAction(catId: string): Promise<ActionResult<GuestTaskViewResult>> {
  return run(async () => {
    const id = parse(uuid, catId);
    return asGuest(async (tx): Promise<GuestTaskViewResult> => {
      const open = await guestTaskOpen(tx, id);
      if (!open.available) {
        const reason = open.reason ?? "no_card";
        return { unavailable: reason, message: GUEST_TASK_UNAVAILABLE_LINE[reason] };
      }
      const cat = await guestTaskCat(tx, id);
      if (!cat) throw new AppError("not_found", "That cat isn't part of the demo.");
      return buildGuestTask(cat, open.seq, open.storyDay);
    });
  });
}

/**
 * Answer a task. The server checks the answer against its own key, records the attempt, and on a right answer
 * records the credit and returns a clearly labelled simulated review. A wrong answer earns nothing and can be
 * tried again. Sending the same right answer twice credits once.
 * Refusals carry `detail`: guest_task:no_card | guest_task:complete | guest_task:done_today | guest_task:stale.
 */
export async function guestTaskAnswerAction(input: GuestAnswerInput): Promise<ActionResult<GuestTaskResult>> {
  return run(async () => {
    const s = parse(answer, input);
    const named = parseGuestTaskKey(s.key);
    if (!named || named.catId !== s.catId.toLowerCase()) throw new AppError("invalid", "That task isn't valid. Open it again.");
    return asGuest(async (tx): Promise<GuestTaskResult> => {
      const cat = await guestTaskCat(tx, s.catId);
      if (!cat) throw new AppError("not_found", "That cat isn't part of the demo.");
      const open = await guestTaskOpen(tx, cat.id);
      if (open.key !== s.key) {
        // Not the current task. A task this guest has already completed is answered again harmlessly (the database
        // credits nothing twice); anything else is refused with the reason.
        const completed = open.reason === "complete" ? 3 : open.reason === "no_card" ? 0 : open.seq - 1;
        if (named.seq > completed) {
          const reason = open.available ? "stale" : open.reason ?? "no_card";
          throw new AppError("conflict", reason === "stale" ? "That task has moved on. Open it again to see the current one." : GUEST_TASK_UNAVAILABLE_LINE[reason], `guest_task:${reason}`);
        }
      }
      const verdict = checkGuestTask(cat, named.seq, s.optionId);
      const a = await guestTaskAttempt(tx, { catId: cat.id, key: s.key, correct: verdict.correct });
      return {
        correct: verdict.correct, feedback: verdict.feedback, credited: a.credited, stage: a.stage, attempts: a.attempts,
        ...(verdict.correct ? { review: simulatedReview(cat, named.seq) } : {}),
      };
    });
  });
}

/** Move the story to the next simulated day. `advanced` is false when no task was completed on the current one. */
export async function guestNextDayAction(): Promise<ActionResult<{ day: number; advanced: boolean; story: GuestStory }>> {
  return run(() => asGuest(async (tx) => {
    const before = (await guestStory(tx)).day;
    const day = await guestNextDay(tx);
    return { day, advanced: day > before, story: await guestStory(tx) };
  }));
}

/** Start the walkthrough again: the guest's tasks, cards, story day and practice logs. The screen asks first; this just does it. */
export async function guestResetAction(): Promise<ActionResult> {
  return run(async () => {
    await asGuest((tx) => guestReset(tx));
    return undefined;
  });
}

/** Everything a guest screen needs to redraw after an answer: story, collection and the simulated weekly goal. */
export async function guestStateAction(): Promise<ActionResult<{ story: GuestStory; cards: FieldbookCardData[]; together: GuestTogether }>> {
  return run(() => asGuest(async (tx) => {
    const story = await guestStory(tx);
    return { story, cards: await guestCards(tx), together: guestTogether(story.credits) };
  }));
}
