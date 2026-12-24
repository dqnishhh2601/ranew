// Moderators: answers waiting for a decision, recent approvals that can still be withdrawn, recent
// first-sighting stamps, the neighbourhood's Fieldbook switch and the pilot's aggregate counts.
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { NeighbourhoodSwitch, StampReviewActions } from "@/components/fieldbook/FieldbookControls";
import { ReasonAction } from "@/components/fieldbook/forms";
import { ReviewActions } from "@/components/fieldbook/TaskForms";
import { PageTitle } from "@/components/ui";
import { invalidateApprovalAction } from "@/app/actions/fieldbook";
import { TASK_KIND_LABEL } from "@/lib/fieldbook";
import { formatWhen } from "@/lib/time";
import { withUser } from "@/server/db";
import { fieldbookState, pilotCounts, recentStamps, reviewQueue } from "@/server/domain/fieldbook";
import { requireModerator, sessionToken } from "@/web/session";

export const metadata = { title: "Review answers" };

const STAMP_LABEL: Record<string, string> = {
  valid: "Showing", origin_voided: "Sighting removed", removed: "Removed by the member", invalidated: "Removed by a moderator",
};

export default async function ReviewPage() {
  const viewer = await requireModerator();
  const tz = viewer.membership.timeZone;
  const now = new Date();
  const { pending, approved, stamps, state, counts } = await withUser(await sessionToken(), async (tx) => ({
    pending: await reviewQueue(tx, "pending"),
    approved: await reviewQueue(tx, "approved", 10),
    stamps: await recentStamps(tx, 15),
    state: await fieldbookState(tx),
    counts: await pilotCounts(tx, 28),
  }));
  const rows: [string, string][] = [
    ["Requests posted", String(counts.requestsEligible)],
    ["Done and independently reviewed", String(counts.requestsDoneReviewed)],
    ["Typical time from posting to done", counts.medianHoursToDone == null ? "Not enough yet" : `${counts.medianHoursToDone} h`],
    ["Neighbours whose help was confirmed", String(counts.peopleHelping)],
    ["Review decisions", String(counts.reviewDecisions)],
    ["Answers sent back", String(counts.answersSentBack)],
    ["Approvals withdrawn", String(counts.approvalsWithdrawn)],
    ["First-sighting stamps", String(counts.firstSightingStamps)],
    ["Stamps removed by the member", String(counts.stampsRemovedByMember)],
    ["Stamps removed by a moderator", String(counts.stampsInvalidated)],
  ];
  return (
    <>
      <Link href="/tasks" className="mb-2 inline-flex min-h-12 items-center gap-1 font-semibold underline underline-offset-4">
        <ArrowLeft className="size-5" aria-hidden="true" />Requests
      </Link>
      <PageTitle title="Review answers">Confirm work a neighbour did, or send it back with a reason. You can&apos;t review your own answer.</PageTitle>

      <section aria-labelledby="pending-title" data-testid="review-pending">
        <h2 id="pending-title" className="font-display text-xl font-semibold">Waiting for a decision</h2>
        {pending.length ? (
          <ul className="mt-1 divide-y divide-hairline border-y border-hairline">
            {pending.map(({ submission: s, task: t }) => (
              <li key={s.id} className="py-4" data-testid="review-item">
                <p className="text-sm text-muted">{t.catName} · {TASK_KIND_LABEL[t.kind]}</p>
                <p className="font-semibold [overflow-wrap:anywhere]"><Link href={`/tasks/${t.id}`} className="underline underline-offset-4">{t.title}</Link></p>
                <p className="mt-2 whitespace-pre-line [overflow-wrap:anywhere]">{s.answer}</p>
                <p className="mt-1 text-sm text-muted">{s.memberId === viewer.userId ? "You" : s.memberName} · done {formatWhen(new Date(s.occurredAt), now, tz)} · sent {formatWhen(new Date(s.submittedAt), now, tz)}</p>
                <div className="mt-3">
                  {s.memberId === viewer.userId
                    ? <p data-testid="review-own">This is your own answer, so a different moderator needs to review it.</p>
                    : <ReviewActions submissionId={s.id} />}
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-muted" data-testid="review-empty">Nothing is waiting for review.</p>}
      </section>

      {approved.length ? (
        <section aria-labelledby="approved-title" className="mt-8" data-testid="review-approved">
          <h2 id="approved-title" className="font-display text-xl font-semibold">Recently approved</h2>
          <p className="text-muted">If an approval turns out to be wrong, withdraw it. The request opens again and the card is redrawn without it.</p>
          <ul className="mt-1 divide-y divide-hairline border-y border-hairline">
            {approved.map(({ submission: s, task: t }) => (
              <li key={s.id} className="py-4">
                <p className="font-semibold [overflow-wrap:anywhere]"><Link href={`/tasks/${t.id}`} className="underline underline-offset-4">{t.title}</Link></p>
                <p className="text-sm text-muted">{t.catName} · {s.memberName} · confirmed by {s.reviewerName ?? "a moderator"}{s.reviewedAt ? `, ${formatWhen(new Date(s.reviewedAt), now, tz)}` : ""}</p>
                <div className="mt-2">
                  <ReasonAction id={`withdraw-${s.id}`} label="Withdraw approval" prompt="Why is this approval being withdrawn?" confirm="Withdraw approval"
                    action={invalidateApprovalAction.bind(null, s.id)} testId="review-withdraw" />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="stamps-title" className="mt-8" data-testid="review-stamps">
        <h2 id="stamps-title" className="font-display text-xl font-semibold">Recent first sightings</h2>
        <p className="text-muted">A stamp comes from a member saying they saw a cat. If one could not have been a real sighting, remove it here with a reason.</p>
        {stamps.length ? (
          <ul className="mt-1 divide-y divide-hairline border-y border-hairline">
            {stamps.map((s) => (
              <li key={s.id} className="py-4" data-status={s.status}>
                <p className="font-semibold">{s.memberName} · {s.catName}</p>
                <p className="text-sm text-muted">{formatWhen(new Date(s.metAt), now, tz)} · {STAMP_LABEL[s.status] ?? s.status}{s.sameDay >= 4 ? ` · ${s.sameDay} first sightings within a day` : ""}</p>
                {s.reason ? <p className="text-sm text-muted [overflow-wrap:anywhere]">Reason given: {s.reason}</p> : null}
                {s.status === "valid" || s.status === "invalidated" ? <div className="mt-2"><StampReviewActions stampId={s.id} status={s.status} /></div> : null}
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-muted">No first sightings yet.</p>}
      </section>

      <section id="fieldbook-switch" aria-labelledby="switch-title" className="mt-8 scroll-mt-6">
        <h2 id="switch-title" className="font-display text-xl font-semibold">Fieldbook for {viewer.membership.neighbourhoodName}</h2>
        <p className="mb-3" data-testid="fieldbook-switch-state">
          {state.enabled ? "Fieldbook is on. Members who prefer not to see it can hide it for themselves." : "Fieldbook is off. Requests and reviews carry on as usual; cards are not shown to anyone."}
        </p>
        <NeighbourhoodSwitch enabled={state.enabled} />
      </section>

      <section aria-labelledby="counts-title" className="mt-8" data-testid="pilot-counts">
        <h2 id="counts-title" className="font-display text-xl font-semibold">Last {counts.days} days</h2>
        <p className="text-muted">Totals for the whole neighbourhood, for checking whether requests are getting done and reviewed. Nobody is ranked or named here.</p>
        <dl className="mt-1 divide-y divide-hairline border-y border-hairline">
          {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-3"><dt>{k}</dt><dd className="font-semibold">{v}</dd></div>)}
        </dl>
      </section>
    </>
  );
}
