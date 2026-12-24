"use server";
// Server actions for Fieldbook and helper requests. Each one re-checks the session; the database then
// re-checks membership, role and every rule. Nothing here accepts a stage, a count or a reviewer.
import { z } from "zod";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { TASK_KINDS } from "@/lib/fieldbook";
import { fromLocalInput } from "@/lib/time";
import {
  claimTask, closeTask, createTask, invalidateApproval, invalidateStamp, releaseTask, removeOwnStamp, reopenTask, restoreStamp,
  reviewSubmission, setFieldbookEnabled, setFieldbookHidden, submitTask,
} from "@/server/domain/fieldbook";
import { asUser } from "@/web/session";

const uuid = z.uuid();
const reason = z.string().trim().min(3).max(200);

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
const done = () => undefined;

// ── the member's own switch, and the neighbourhood's ──
export async function setFieldbookHiddenAction(hidden: boolean): Promise<ActionResult> {
  return run(async () => {
    const h = parse(z.boolean(), hidden);
    await asUser((tx) => setFieldbookHidden(tx, h));
    return done();
  });
}

export async function setFieldbookEnabledAction(enabled: boolean, why: string): Promise<ActionResult> {
  return run(async () => {
    const on = parse(z.boolean(), enabled);
    const r = parse(reason, why, "Give a short reason.");
    await asUser((tx) => setFieldbookEnabled(tx, on, r));
    return done();
  });
}

// ── stamps: correction ──
export async function removeStampAction(catId: string): Promise<ActionResult> {
  return run(async () => {
    const id = parse(uuid, catId);
    await asUser((tx) => removeOwnStamp(tx, id));
    return done();
  });
}

export async function invalidateStampAction(stampId: string, why: string): Promise<ActionResult> {
  return run(async () => {
    const id = parse(uuid, stampId);
    const r = parse(reason, why, "Give a short reason.");
    await asUser((tx) => invalidateStamp(tx, id, r));
    return done();
  });
}

export async function restoreStampAction(stampId: string, why: string): Promise<ActionResult> {
  return run(async () => {
    const id = parse(uuid, stampId);
    const r = parse(reason, why, "Give a short reason.");
    await asUser((tx) => restoreStamp(tx, id, r));
    return done();
  });
}

// ── helper requests ──
const newTask = z.object({
  catId: uuid,
  kind: z.enum(TASK_KINDS),
  title: z.string().trim().min(8).max(80),
  detail: z.string().trim().max(280).nullish(),
  assigneeId: uuid.nullish(),
  confirmEveryday: z.boolean(),
});
export type NewTaskInput = z.input<typeof newTask>;

export async function createTaskAction(input: NewTaskInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const s = parse(newTask, input, "Describe the request in 8 to 80 characters and choose a cat.");
    const id = await asUser((tx) => createTask(tx, {
      catId: s.catId, kind: s.kind, title: s.title, detail: s.detail || null, assigneeId: s.assigneeId ?? null, confirmEveryday: s.confirmEveryday,
    }));
    return { id };
  });
}

export async function claimTaskAction(taskId: string): Promise<ActionResult> {
  return run(async () => {
    const id = parse(uuid, taskId);
    await asUser((tx) => claimTask(tx, id));
    return done();
  });
}

export async function releaseTaskAction(taskId: string): Promise<ActionResult> {
  return run(async () => {
    const id = parse(uuid, taskId);
    await asUser((tx) => releaseTask(tx, id));
    return done();
  });
}

const answer = z.object({
  taskId: uuid,
  /** Chosen once by the form. A retry, a double tap or a second tab sends the same id and gets the same row. */
  requestId: uuid,
  answer: z.string().trim().min(3).max(400),
  /** null = now (server time). Otherwise a datetime-local value in the neighbourhood's zone. */
  localTime: z.string().max(20).nullable(),
});
export type AnswerInput = z.input<typeof answer>;

export async function submitTaskAction(input: AnswerInput): Promise<ActionResult<{ submissionId: string }>> {
  return run(async () => {
    const s = parse(answer, input, "Say what you found in 3 to 400 characters.");
    const submissionId = await asUser(async (tx, viewer) => {
      const occurredAt = s.localTime ? fromLocalInput(s.localTime, viewer.membership.timeZone) : null;
      if (s.localTime && !occurredAt) throw new AppError("invalid", "That time isn't valid.");
      return submitTask(tx, { taskId: s.taskId, requestId: s.requestId, answer: s.answer, occurredAt });
    });
    return { submissionId };
  });
}

const review = z.object({ submissionId: uuid, approve: z.boolean(), reason: z.string().trim().max(280).nullish() });

/** The reviewer is the signed-in moderator. There is no field for one. */
export async function reviewSubmissionAction(input: z.input<typeof review>): Promise<ActionResult> {
  return run(async () => {
    const s = parse(review, input);
    await asUser((tx) => reviewSubmission(tx, s.submissionId, s.approve, s.reason || null));
    return done();
  });
}

export async function reopenTaskAction(taskId: string, why: string): Promise<ActionResult> {
  return run(async () => {
    const id = parse(uuid, taskId);
    const r = parse(reason, why, "Give a short reason.");
    await asUser((tx) => reopenTask(tx, id, r));
    return done();
  });
}

export async function invalidateApprovalAction(submissionId: string, why: string): Promise<ActionResult> {
  return run(async () => {
    const id = parse(uuid, submissionId);
    const r = parse(reason, why, "Give a short reason.");
    await asUser((tx) => invalidateApproval(tx, id, r));
    return done();
  });
}

export async function closeTaskAction(taskId: string, why: string): Promise<ActionResult> {
  return run(async () => {
    const id = parse(uuid, taskId);
    const r = parse(reason, why, "Give a short reason.");
    await asUser((tx) => closeTask(tx, id, r));
    return done();
  });
}
