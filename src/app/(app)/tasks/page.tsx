// Requests: small everyday jobs a moderator has asked for. Optional, never pressing, never about a person.
// Welfare concerns live in private reports and are deliberately absent from this screen.
import Link from "next/link";
import { ChevronRight, ClipboardCheck, Plus } from "lucide-react";
import { OfflineNote } from "@/components/fieldbook/forms";
import { LinkButton, PageTitle } from "@/components/ui";
import { TASK_KIND_LABEL, TASK_STATUS_LABEL, type HelperTask } from "@/lib/fieldbook";
import { withUser } from "@/server/db";
import { listTasks, pendingReviewCount } from "@/server/domain/fieldbook";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Requests" };

function statusText(t: HelperTask, me: string): string {
  if (t.status === "claimed") return t.claimedBy === me ? "You have this in hand" : `${t.claimedByName ?? "A neighbour"} has this in hand`;
  if (t.status === "submitted") return t.claimedBy === me ? "Your answer is waiting for review" : "Answered, waiting for review";
  if (t.status === "open" && t.assignedTo) return t.assignedTo === me ? "Asked of you" : `Asked of ${t.assignedToName ?? "a neighbour"}`;
  return TASK_STATUS_LABEL[t.status];
}

function TaskList({ id, title, note, tasks, me }: { id: string; title: string; note?: string; tasks: HelperTask[]; me: string }) {
  if (!tasks.length) return null;
  return (
    <section aria-labelledby={id} className="mt-7" data-testid={id}>
      <h2 id={id} className="font-display text-xl font-semibold">{title}</h2>
      {note ? <p className="text-muted">{note}</p> : null}
      <ul className="mt-1 divide-y divide-hairline border-y border-hairline">
        {tasks.map((t) => (
          <li key={t.id}>
            <Link href={`/tasks/${t.id}`} className="flex min-h-12 items-center justify-between gap-3 py-3" data-testid="task-row" data-status={t.status}>
              <span className="min-w-0">
                <span className="block font-semibold [overflow-wrap:anywhere]">{t.title}</span>
                <span className="block text-sm text-muted">{t.catName} · {TASK_KIND_LABEL[t.kind]} · {statusText(t, me)}</span>
              </span>
              <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function TasksPage() {
  const viewer = await requireMember();
  if (viewer.isGuest) {
    return (
      <>
        <PageTitle title="Requests">Small everyday jobs a moderator has asked neighbours to help with.</PageTitle>
        <p>Requests are for caretakers who have joined a neighbourhood. As a guest you can look around the map and try a practice log.</p>
        <div className="mt-4"><LinkButton href="/guest" tone="secondary" className="w-full">About the guest demo</LinkButton></div>
      </>
    );
  }
  const me = viewer.userId;
  const isMod = viewer.membership.role === "moderator";
  const { tasks, toReview } = await withUser(await sessionToken(), async (tx) => ({
    tasks: await listTasks(tx),
    toReview: isMod ? await pendingReviewCount(tx) : 0,
  }));
  const mine = tasks.active.filter((t) => t.claimedBy === me);
  const open = tasks.active.filter((t) => t.status === "open");
  const others = tasks.active.filter((t) => t.status !== "open" && t.claimedBy !== me);
  return (
    <>
      <PageTitle title="Requests">Small everyday jobs a moderator has asked for. Picking one up is always optional.</PageTitle>
      <OfflineNote />
      {isMod ? (
        <div className="flex flex-wrap gap-2">
          <LinkButton href="/tasks/new" tone="secondary" data-testid="task-new-link"><Plus className="size-5" aria-hidden="true" />Post a request</LinkButton>
          <LinkButton href="/tasks/review" tone="secondary" data-testid="task-review-link">
            <ClipboardCheck className="size-5" aria-hidden="true" />{toReview ? `Review answers (${toReview})` : "Review answers"}
          </LinkButton>
        </div>
      ) : null}
      <TaskList id="tasks-mine" title="With you" tasks={mine} me={me} />
      <TaskList id="tasks-open" title="Open" tasks={open} me={me} />
      <TaskList id="tasks-others" title="With a neighbour" tasks={others} me={me} />
      {!tasks.active.length ? (
        <div className="mt-6 rounded-[1.25rem] border border-line bg-paper p-5" data-testid="tasks-empty">
          <p className="font-display text-xl font-semibold">Nothing is waiting</p>
          <p className="mt-1">There are no open requests in {viewer.membership.neighbourhoodName} right now. Ordinary care carries on as usual.</p>
        </div>
      ) : null}
      <TaskList id="tasks-finished" title="Recently finished" tasks={tasks.finished} me={me} />
      <p className="mt-8 text-sm text-muted">Worried about a cat&apos;s health or safety? That is not a request. <Link href="/report" className="font-semibold text-ink underline underline-offset-4">Send a private report</Link> instead.</p>
    </>
  );
}
