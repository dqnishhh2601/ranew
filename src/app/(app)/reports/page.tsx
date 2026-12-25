import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckChip, ReportStatusChip, ReportTypeChip } from "@/components/ReportBits";
import { ReportCheck } from "@/components/ReportCheck";
import { Card, EmptyState, LinkButton, Notice, PageTitle, SectionTitle } from "@/components/ui";
import { formatAgo, formatWhen } from "@/lib/time";
import { withUser } from "@/server/db";
import { guestReportsToAnswer } from "@/server/domain/reports";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Neighbours' reports" };

/**
 * Where verified caretakers answer reports sent by visitors with no account. A "possible abuse" report never
 * appears here (moderators only), and neither does any report from an account holder.
 */
export default async function NeighbourReportsPage() {
  const viewer = await requireMember();
  if (viewer.isGuest) redirect("/me/reports");
  const m = viewer.membership;
  const isMod = m.role === "moderator";
  const allowed = isMod || m.verification === "verified";
  const now = new Date();
  const reports = allowed ? await withUser(await sessionToken(), (tx) => guestReportsToAnswer(tx)) : [];
  const waiting = reports.filter((r) => r.status !== "closed" && r.check.state !== "done");
  const answered = reports.filter((r) => r.status === "closed" || r.check.state === "done");
  const when = (iso: string) => formatWhen(new Date(iso), now, m.timeZone);

  return (
    <>
      <p className="mb-2"><Link href="/community" className="inline-flex min-h-12 items-center font-semibold text-ember-700 underline">← Community</Link></p>
      <PageTitle title="Neighbours' reports">What visitors without an account have told {m.neighbourhoodName}&apos;s caretakers.</PageTitle>
      {!allowed ? (
        <EmptyState title="For verified caretakers" action={<LinkButton href="/me/verification">Caretaker verification</LinkButton>}>
          Reports from visitors are answered by verified caretakers and moderators. Ask a moderator to verify you to help with them.
        </EmptyState>
      ) : (
        <>
          <Notice tone="info" className="mb-4">
            <span data-testid="reports-how">Take a report, go and look, then record what you found. The visitor is told each step in a fixed sentence; they never see your name. Don&apos;t copy a report into a note, a caption or any shared page. Closing a report is a moderator&apos;s decision.</span>
          </Notice>
          <SectionTitle id="reports-waiting">Waiting <span className="font-normal text-cocoa-700">({waiting.length})</span></SectionTitle>
          {waiting.length === 0 ? <p className="text-cocoa-700" data-testid="reports-none">Nothing is waiting. Thank you.</p> : (
            <ul className="space-y-3" aria-labelledby="reports-waiting" data-testid="guest-reports">
              {waiting.map((r) => (
                <li key={r.id}>
                  <Card className="bg-surface">
                    <p className="flex flex-wrap items-center gap-1.5"><ReportTypeChip type={r.type} urgency={r.urgency} /><CheckChip check={r.check} showName /></p>
                    <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]" data-testid="guest-report-text">{r.text}</p>
                    <p className="mt-1 text-sm text-cocoa-700">
                      {r.catName ? `${r.catName} · ` : ""}{r.zoneName ? `${r.zoneName} · ` : ""}{r.observedAt ? `Seen ${when(r.observedAt)} · ` : ""}Sent {formatAgo(new Date(r.submittedAt), now)}
                    </p>
                    <ReportCheck id={r.id} check={r.check} closed={false} canRelease={isMod} />
                  </Card>
                </li>
              ))}
            </ul>
          )}
          {answered.length ? (
            <>
              <SectionTitle id="reports-answered">Answered</SectionTitle>
              <ul className="space-y-2" aria-labelledby="reports-answered" data-testid="guest-reports-answered">
                {answered.map((r) => (
                  <li key={r.id} className="rounded-2xl bg-surface p-3 ring-1 ring-cream-200">
                    <p className="flex flex-wrap items-center gap-1.5"><ReportStatusChip status={r.status} /><CheckChip check={r.check} showName /></p>
                    <p className="mt-1 [overflow-wrap:anywhere]">{r.excerpt}{r.excerpt.length >= 140 ? "…" : ""}</p>
                    <p className="mt-1 text-sm text-cocoa-700">{r.catName ? `${r.catName} · ` : ""}{r.check.byName && r.check.at ? `${r.check.byMe ? "You" : r.check.byName} · ${when(r.check.at)}` : `Sent ${when(r.submittedAt)}`}</p>
                    {r.check.outcome === "needs_care" && r.catName && r.catId ? <p className="mt-1 text-sm text-cocoa-700">Care is needed: <Link href={`/cats/${r.catId}`} className="font-semibold underline">open a follow-up from {r.catName}&apos;s page</Link> so other caretakers can see it.</p> : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      )}
    </>
  );
}
