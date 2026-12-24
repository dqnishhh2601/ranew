// One request: what is asked, who has it, and the one thing the viewer can do next.
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { OfflineNote } from "@/components/fieldbook/forms";
import { AnswerForm, ClaimButton, ModeratorTaskTools, ReviewActions } from "@/components/fieldbook/TaskForms";
import { Notice } from "@/components/ui";
import { taskActions, TASK_KIND_HELP, TASK_KIND_LABEL, TASK_STATUS_LABEL, type TaskSubmission } from "@/lib/fieldbook";
import { formatWhen, toLocalInput } from "@/lib/time";
import { withUser } from "@/server/db";
import { getTask, taskEvents, taskSubmissions } from "@/server/domain/fieldbook";
import { requireCaretaker, sessionToken } from "@/web/session";

export const metadata = { title: "Request" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SUB_LABEL: Record<TaskSubmission["status"], string> = {
  pending: "Waiting for review",
  approved: "Approved",
  rejected: "Sent back",
  invalidated: "Approval withdrawn",
  withdrawn: "Closed before review",
};
const EVENT_LABEL: Record<string, string> = {
  created: "Posted", claimed: "Picked up", released: "Handed back", submitted: "Answered", approved: "Approved",
  rejected: "Sent back", reopened: "Reopened", invalidated: "Approval withdrawn", closed: "Closed",
};

export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ posted?: string }> }) {
  const viewer = await requireCaretaker("fieldbook");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const isMod = viewer.membership.role === "moderator";
  const tz = viewer.membership.timeZone;
  const { task, subs, events } = await withUser(await sessionToken(), async (tx) => {
    const task = await getTask(tx, id);
    if (!task) return { task: null, subs: [], events: [] };
    return { task, subs: await taskSubmissions(tx, id), events: isMod ? await taskEvents(tx, id) : [] };
  });
  if (!task) notFound();

  const now = new Date();
  const can = taskActions(task, { id: viewer.userId, isModerator: isMod });
  const pending = subs.find((s) => s.status === "pending") ?? null;
  const approved = subs.find((s) => s.status === "approved") ?? null;
  const myLast = subs.find((s) => s.memberId === viewer.userId) ?? null;
  const posted = (await searchParams).posted === "1";
  const holder = task.claimedBy === viewer.userId ? "You" : task.claimedByName ?? "A neighbour";

  return (
    <>
      <Link href="/tasks" className="mb-2 inline-flex min-h-12 items-center gap-1 font-semibold underline underline-offset-4">
        <ArrowLeft className="size-5" aria-hidden="true" />Requests
      </Link>
      <OfflineNote />
      {posted ? <Notice tone="success" className="mb-4">Posted. A different neighbour can pick it up now.</Notice> : null}
      <header data-testid="task-detail" data-status={task.status}>
        <p className="text-sm text-muted">{TASK_KIND_LABEL[task.kind]} · {task.catActive ? <Link href={`/cats/${task.catId}`} className="font-semibold text-ink underline underline-offset-4">{task.catName}</Link> : task.catName}</p>
        <h1 className="font-display text-[1.75rem] font-bold leading-tight [overflow-wrap:anywhere]">{task.title}</h1>
        {task.detail ? <p className="mt-2 whitespace-pre-line [overflow-wrap:anywhere]">{task.detail}</p> : null}
        <p className="mt-2 text-sm text-muted">{TASK_KIND_HELP[task.kind]}</p>
      </header>

      <dl className="mt-4 divide-y divide-hairline border-y border-hairline">
        <div className="flex justify-between gap-4 py-3"><dt className="text-muted">Status</dt><dd className="text-right font-semibold" data-testid="task-status">{TASK_STATUS_LABEL[task.status]}</dd></div>
        <div className="flex justify-between gap-4 py-3"><dt className="text-muted">Asked by</dt><dd className="text-right">{task.createdBy === viewer.userId ? "You" : task.createdByName}, {formatWhen(new Date(task.createdAt), now, tz)}</dd></div>
        {task.assignedTo ? <div className="flex justify-between gap-4 py-3"><dt className="text-muted">Asked of</dt><dd className="text-right">{task.assignedTo === viewer.userId ? "You" : task.assignedToName ?? "A neighbour"}</dd></div> : null}
        {task.claimedBy && task.claimedAt ? <div className="flex justify-between gap-4 py-3"><dt className="text-muted">{task.status === "done" ? "Done by" : "In hand with"}</dt><dd className="text-right">{holder}, since {formatWhen(new Date(task.claimedAt), now, tz)}</dd></div> : null}
      </dl>

      <section className="mt-5" aria-label="What you can do">
        {!task.catActive ? <Notice tone="info">This profile was merged into another one, so the request can&apos;t be picked up as it stands.</Notice> : null}
        {can.claim ? <ClaimButton taskId={task.id} /> : null}
        {can.blocked ? <p data-testid="task-blocked">{can.blocked}</p> : null}
        {can.submit ? (
          <>
            {myLast?.status === "rejected" ? (
              <Notice tone="warning" className="mb-4" title="Your last answer was sent back">
                <span data-testid="task-rejected-reason">{myLast.reason ?? "No reason was given."}</span> You can answer again below.
              </Notice>
            ) : null}
            <AnswerForm taskId={task.id} nowLocal={toLocalInput(now, tz)} claimedLocal={toLocalInput(new Date(task.claimedAt ?? task.createdAt), tz)} />
          </>
        ) : null}
        {task.status === "claimed" && !can.submit ? <p>{holder} picked this up. Nothing more is needed from you.</p> : null}
        {task.status === "submitted" && task.claimedBy === viewer.userId ? (
          <Notice tone="info" title="Sent for review"><span data-testid="task-waiting">A different neighbour needs to confirm it. Nothing changes on your card until they do.</span></Notice>
        ) : null}
        {task.status === "done" && approved && approved.memberId === viewer.userId ? (
          <Notice tone="success" title="Confirmed"><span data-testid="task-confirmed">{approved.reviewerName ?? "A neighbour"} confirmed your answer.</span></Notice>
        ) : null}
        {task.status === "closed" ? <p>This request was closed. Nobody needs to do anything.</p> : null}
      </section>

      {subs.length ? (
        <section aria-labelledby="answers-title" className="mt-7">
          <h2 id="answers-title" className="font-display text-xl font-semibold">{isMod ? "Answers" : "Your answers"}</h2>
          <ul className="mt-1 divide-y divide-hairline border-y border-hairline">
            {subs.map((s) => (
              <li key={s.id} className="py-3" data-testid="task-answer" data-status={s.status}>
                <p className="text-sm text-muted">{s.memberId === viewer.userId ? "You" : s.memberName} · {SUB_LABEL[s.status]} · done {formatWhen(new Date(s.occurredAt), now, tz)}</p>
                <p className="mt-1 whitespace-pre-line [overflow-wrap:anywhere]">{s.answer}</p>
                {s.reason && s.status !== "approved" ? <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">Reason given: {s.reason}</p> : null}
                {s.status === "approved" && s.reviewerName ? <p className="mt-1 text-sm text-muted">Confirmed by {s.reviewerName}</p> : null}
                {isMod && s.status === "pending" ? (
                  <div className="mt-3">
                    {s.memberId === viewer.userId
                      ? <p data-testid="review-own">This is your own answer, so a different moderator needs to review it.</p>
                      : <ReviewActions submissionId={s.id} />}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {isMod ? (
        <section aria-labelledby="mod-title" className="mt-7">
          <h2 id="mod-title" className="font-display text-xl font-semibold">Moderator tools</h2>
          <p className="mb-3 text-muted">Each of these needs a reason and is kept in the audit trail. None of them gives anyone credit.</p>
          <ModeratorTaskTools taskId={task.id} canClose={can.close} canReopen={can.reopen && !pending} canRelease={can.release && task.claimedBy !== viewer.userId}
            approvedSubmissionId={approved && task.status === "done" ? approved.id : null} />
          {events.length ? (
            <ol className="mt-4 divide-y divide-hairline border-y border-hairline" data-testid="task-events">
              {events.map((e, i) => (
                <li key={i} className="py-2">
                  <p><span className="font-semibold">{EVENT_LABEL[e.action] ?? e.action}</span> · {e.actorName} · <span className="text-muted">{formatWhen(new Date(e.at), now, tz)}</span></p>
                  {e.reason ? <p className="text-sm text-muted [overflow-wrap:anywhere]">{e.reason}</p> : null}
                </li>
              ))}
            </ol>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
