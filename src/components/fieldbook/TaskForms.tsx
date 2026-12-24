"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Hand, Send, Undo2 } from "lucide-react";
import {
  claimTaskAction, closeTaskAction, createTaskAction, invalidateApprovalAction, releaseTaskAction, reopenTaskAction,
  reviewSubmissionAction, submitTaskAction,
} from "@/app/actions/fieldbook";
import { Button, Field, Input, Notice, Select, Textarea, cx } from "@/components/ui";
import { TASK_KINDS, TASK_KIND_HELP, TASK_KIND_LABEL, type TaskKind } from "@/lib/fieldbook";
import { unsafeTextReason, UNSAFE_HELP } from "@/lib/safety";
import { ReasonAction, useRun } from "./forms";

const newId = () => crypto.randomUUID();

/** Pick a request up. This only tells neighbours someone is on it; it earns nothing. */
export function ClaimButton({ taskId }: { taskId: string }) {
  const { busy, error, run } = useRun();
  return (
    <div className="space-y-2">
      {error ? <Notice tone="warning">{error}</Notice> : null}
      <Button type="button" disabled={busy} onClick={() => void run(() => claimTaskAction(taskId))} data-testid="task-claim" className="w-full sm:w-auto">
        <Hand className="size-5" aria-hidden="true" />{busy ? "Saving…" : "I'll do this"}
      </Button>
      <p className="text-sm text-muted">Picking it up just tells neighbours someone is on it. You can hand it back at any time.</p>
    </div>
  );
}

/** Answer a request you have in hand, or hand it back. The answer goes to a different neighbour for review. */
export function AnswerForm({ taskId, nowLocal, claimedLocal }: { taskId: string; nowLocal: string; claimedLocal: string }) {
  const { busy, error, run } = useRun();
  const release = useRun();
  // One id per answer: a retry after a dropped connection, a double tap or a second tab sends the same one.
  const [requestId, setRequestId] = useState(newId);
  const [text, setText] = useState("");
  const [when, setWhen] = useState<"now" | "earlier">("now");
  const [local, setLocal] = useState(nowLocal);
  const unsafe = unsafeTextReason(text);
  const send = () => run(
    () => submitTaskAction({ taskId, requestId, answer: text, localTime: when === "now" ? null : local }),
    () => { setText(""); setRequestId(newId()); },
  );
  return (
    <form className="space-y-4" data-testid="task-answer-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <Field label="What did you find?" htmlFor="task-answer" hint="A sentence or two is enough. Leave out names, phone numbers and exact places.">
        <Textarea id="task-answer" value={text} onChange={(e) => setText(e.target.value)} maxLength={400} rows={3} aria-describedby="task-answer-hint" />
      </Field>
      {unsafe ? <Notice tone="warning">{UNSAFE_HELP[unsafe]}</Notice> : null}
      <fieldset>
        <legend className="mb-1.5 font-semibold text-ink">When did you do this?</legend>
        <div className="flex flex-wrap gap-2">
          {(["now", "earlier"] as const).map((v) => (
            <label key={v} className={cx("flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border px-4 font-semibold", when === v ? "border-ink bg-apricot" : "border-line bg-paper")}>
              <input type="radio" name="task-when" value={v} checked={when === v} onChange={() => setWhen(v)} className="size-5 accent-[#302720]" />
              {v === "now" ? "Just now" : "Earlier"}
            </label>
          ))}
        </div>
        {when === "earlier" ? (
          <div className="mt-2">
            <label htmlFor="task-when-at" className="mb-1.5 block text-sm font-semibold">Date and time</label>
            <Input id="task-when-at" type="datetime-local" value={local} min={claimedLocal} max={nowLocal} onChange={(e) => setLocal(e.target.value)} aria-describedby="task-when-hint" />
            <p id="task-when-hint" className="mt-1.5 text-sm text-muted">Any time since you picked this up.</p>
          </div>
        ) : null}
      </fieldset>
      {error ? <Notice tone="warning">{error}</Notice> : null}
      {release.error ? <Notice tone="warning">{release.error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || release.busy || text.trim().length < 3 || !!unsafe} data-testid="task-submit">
          <Send className="size-5" aria-hidden="true" />{busy ? "Sending…" : "Send for review"}
        </Button>
        <Button type="button" tone="secondary" disabled={busy || release.busy} onClick={() => void release.run(() => releaseTaskAction(taskId))} data-testid="task-release">
          <Undo2 className="size-5" aria-hidden="true" />I can&apos;t after all
        </Button>
      </div>
    </form>
  );
}

/** A moderator's decision on someone else's answer. There is nowhere to say who the reviewer is: it is whoever is signed in. */
export function ReviewActions({ submissionId }: { submissionId: string }) {
  const { busy, error, run } = useRun();
  return (
    <div className="space-y-2">
      {error ? <Notice tone="warning">{error}</Notice> : null}
      <div className="flex flex-wrap items-start gap-2">
        <Button type="button" disabled={busy} onClick={() => void run(() => reviewSubmissionAction({ submissionId, approve: true }))} data-testid="review-approve">
          <Check className="size-5" aria-hidden="true" />{busy ? "Saving…" : "Approve"}
        </Button>
        <ReasonAction id={`back-${submissionId}`} label="Send back" prompt="What needs changing?" confirm="Send back"
          hint="The neighbour sees this and can answer again."
          action={(reason) => reviewSubmissionAction({ submissionId, approve: false, reason })} testId="review-reject" />
      </div>
    </div>
  );
}

/** Moderator tools for a request. Each needs a reason and is written to the audit trail. */
export function ModeratorTaskTools({ taskId, canClose, canReopen, canRelease = false, approvedSubmissionId }: {
  taskId: string; canClose: boolean; canReopen: boolean; canRelease?: boolean; approvedSubmissionId: string | null;
}) {
  const release = useRun();
  if (!canClose && !canReopen && !canRelease && !approvedSubmissionId) return null;
  return (
    <div className="flex flex-wrap items-start gap-2">
      {release.error ? <Notice tone="warning" className="w-full">{release.error}</Notice> : null}
      {canRelease ? (
        <Button type="button" tone="secondary" disabled={release.busy} onClick={() => void release.run(() => releaseTaskAction(taskId))} data-testid="task-mod-release">
          <Undo2 className="size-5" aria-hidden="true" />{release.busy ? "Saving…" : "Put back to open"}
        </Button>
      ) : null}
      {approvedSubmissionId ? (
        <ReasonAction id={`withdraw-${taskId}`} label="Withdraw approval" prompt="Why is this approval being withdrawn?" confirm="Withdraw approval"
          hint="The request opens again and the approval stops counting."
          action={(reason) => invalidateApprovalAction(approvedSubmissionId, reason)} testId="task-invalidate" />
      ) : null}
      {canReopen ? (
        <ReasonAction id={`reopen-${taskId}`} label="Reopen request" prompt="Why does this need doing again?" confirm="Reopen request"
          action={(reason) => reopenTaskAction(taskId, reason)} testId="task-reopen" />
      ) : null}
      {canClose ? (
        <ReasonAction id={`close-${taskId}`} label="Close request" prompt="Why is this no longer needed?" confirm="Close request"
          hint="Closing gives nobody credit. An answer that is waiting is marked withdrawn."
          action={(reason) => closeTaskAction(taskId, reason)} testId="task-close" />
      ) : null}
    </div>
  );
}

export function CreateTaskForm({ cats, members, defaultCatId }: {
  cats: { id: string; name: string; mapHidden: boolean }[]; members: { id: string; name: string }[]; defaultCatId?: string;
}) {
  const router = useRouter();
  const { busy, error, run } = useRun();
  const [catId, setCatId] = useState(defaultCatId && cats.some((c) => c.id === defaultCatId) ? defaultCatId : cats[0]?.id ?? "");
  const [kind, setKind] = useState<TaskKind>("profile_detail");
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [assignee, setAssignee] = useState("");
  const [confirm, setConfirm] = useState(false);
  const unsafe = unsafeTextReason(`${title} ${detail}`);
  const hidden = cats.find((c) => c.id === catId)?.mapHidden ?? false;
  const blockedKind = kind === "care_check" && hidden;
  const ready = !!catId && title.trim().length >= 8 && confirm && !unsafe && !blockedKind;
  return (
    <form className="space-y-5" data-testid="task-create-form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => createTaskAction({ catId, kind, title, detail: detail || null, assigneeId: assignee || null, confirmEveryday: confirm }),
          (d) => router.push(`/tasks/${d.id}?posted=1`));
      }}>
      <Field label="Which cat is this about?" htmlFor="task-cat">
        <Select id="task-cat" value={catId} onChange={(e) => setCatId(e.target.value)}>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Field>
      <fieldset>
        <legend className="mb-1.5 font-semibold text-ink">What kind of help?</legend>
        <div className="divide-y divide-hairline border-y border-hairline">
          {TASK_KINDS.map((k) => (
            <label key={k} className={cx("flex min-h-12 cursor-pointer items-start gap-3 px-1 py-3", kind === k && "bg-apricot/50")}>
              <input type="radio" name="task-kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="mt-1 size-5 accent-[#302720]" />
              <span><span className="block font-semibold">{TASK_KIND_LABEL[k]}</span><span className="block text-sm text-muted">{TASK_KIND_HELP[k]}</span></span>
            </label>
          ))}
        </div>
        {blockedKind ? <Notice tone="warning" className="mt-2">This cat is kept off the map. An in-person check for it is arranged privately, not as a shared request.</Notice> : null}
      </fieldset>
      <Field label="The request, in one line" htmlFor="task-title" hint="For example: Check Kaya's ear tip in recent photos.">
        <Input id="task-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} aria-describedby="task-title-hint" />
      </Field>
      <Field label={<>Anything that helps <span className="font-normal text-muted">(optional)</span></>} htmlFor="task-detail"
        hint="No names, phone numbers, addresses or exact spots. Never ask anyone to chase, handle or go looking for a cat.">
        <Textarea id="task-detail" value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={280} rows={3} aria-describedby="task-detail-hint" />
      </Field>
      {unsafe ? <Notice tone="warning">{UNSAFE_HELP[unsafe]}</Notice> : null}
      <Field label={<>Ask one neighbour in particular <span className="font-normal text-muted">(optional)</span></>} htmlFor="task-assignee">
        <Select id="task-assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Anyone in the neighbourhood</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </Select>
      </Field>
      <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-line bg-paper p-3">
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 size-6 accent-[#302720]" data-testid="task-confirm" />
        <span>This is an everyday request. It is not a welfare concern and it is not about any person. Those go in a private report.</span>
      </label>
      {error ? <Notice tone="warning">{error}</Notice> : null}
      <Button type="submit" disabled={busy || !ready} data-testid="task-post">{busy ? "Posting…" : "Post request"}</Button>
      <p className="text-sm text-muted">You can&apos;t pick up a request you posted, and nobody can approve their own answer.</p>
    </form>
  );
}
