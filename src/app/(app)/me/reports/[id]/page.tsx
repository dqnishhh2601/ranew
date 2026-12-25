import { notFound } from "next/navigation";
import { CheckChip, GUEST_STATUS_HELP, ReportStatusChip, ReportTypeChip, STATUS_HELP } from "@/components/ReportBits";
import { Card, LinkButton, Notice, PageTitle, SectionTitle } from "@/components/ui";
import { formatWhen } from "@/lib/time";
import { withUser } from "@/server/db";
import { getReport } from "@/server/domain/reports";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Your report" };
const UUID = /^[0-9a-f-]{36}$/i;

/** The reporter's private receipt. Moderator notes and status reasons are never loaded here. */
export default async function MyReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string }> }) {
  const viewer = await requireMember();
  const { id } = await params;
  const sp = await searchParams;
  if (!UUID.test(id)) notFound();
  const r = await withUser(await sessionToken(), (tx) => getReport(tx, id));
  if (!r || !r.mine) notFound();
  const now = new Date();
  const tz = viewer.membership.timeZone;
  return (
    <>
      <PageTitle title="Your report"><span className="flex flex-wrap items-center gap-1.5"><ReportStatusChip status={r.status} /><ReportTypeChip type={r.type} urgency={r.urgency} />{r.fromGuest && r.type !== "possible_abuse" ? <CheckChip check={r.check} /> : null}</span></PageTitle>
      {sp.sent ? (
        <Notice tone="success" className="mb-4" title="Report received">
          <span data-testid="report-receipt">Reference {r.id.slice(0, 8).toUpperCase()} · sent {formatWhen(new Date(r.submittedAt), now, tz)}. {r.fromGuest ? (r.type === "possible_abuse" ? "It went to this neighbourhood's moderators only. " : "It went to this neighbourhood's caretakers and moderators. ") : ""}{r.fromGuest ? "They are volunteers; come back to this page in this browser to see what they tell you." : "Moderators are volunteers; this page will show any update they send you."}</span>
        </Notice>
      ) : null}
      <Card>
        <p className="font-semibold" data-testid="report-status-line">{r.fromGuest ? GUEST_STATUS_HELP(r.status, r.check, r.type === "possible_abuse") : STATUS_HELP[r.status]}</p>
        <p className="text-sm text-cocoa-700">Status changed {formatWhen(new Date(r.statusChangedAt), now, tz)}. Ranew does not contact authorities on your behalf.</p>
      </Card>

      <SectionTitle>What you sent</SectionTitle>
      <Card>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" data-testid="report-reviewed-text">{r.reviewed}</p>
        {r.descriptionSource !== "original" ? (
          <details className="mt-3">
            <summary className="min-h-12 cursor-pointer py-3 font-semibold text-ember-700">Your original words (also kept)</summary>
            <p className="whitespace-pre-wrap text-cocoa-700 [overflow-wrap:anywhere]">{r.original}</p>
          </details>
        ) : null}
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-cocoa-700">
          {r.catName ? (<><dt className="font-semibold">Cat</dt><dd>{r.catName}</dd></>) : null}
          {r.zoneName ? (<><dt className="font-semibold">Area</dt><dd>{r.zoneName}</dd></>) : null}
          {r.observedAt ? (<><dt className="font-semibold">Observed</dt><dd>{formatWhen(new Date(r.observedAt), now, tz)}</dd></>) : null}
          {r.preciseLocation ? (<><dt className="font-semibold">Exact place</dt><dd className="[overflow-wrap:anywhere]">{r.preciseLocation}</dd></>) : null}
        </dl>
        {!r.preciseLocation && r.locationHidden && !r.fromGuest ? <p className="mt-2 text-sm text-cocoa-700">If you gave an exact place, it is stored safely and shown only to moderators who are also verified caretakers — so it isn&apos;t repeated on this page.</p> : null}
        {r.evidence.length ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- private evidence, served by an access-checked route */}
            {r.evidence.map((e) => <img key={e} src={`/api/evidence/${e}`} alt="Photo attached to this report" className="size-24 rounded-xl bg-cream-200 object-cover" />)}
          </div>
        ) : null}
      </Card>

      <SectionTitle>{r.fromGuest ? "What the caretakers told you" : "Updates from moderators"}</SectionTitle>
      {r.updates_list.length === 0 ? <p className="text-cocoa-700">No updates yet.</p> : (
        <ul className="space-y-2" data-testid="report-updates">
          {r.updates_list.map((u, i) => <li key={i} className="rounded-2xl bg-surface p-3 ring-1 ring-cream-200"><p className="[overflow-wrap:anywhere]">{u.body}</p><p className="mt-1 text-sm text-cocoa-700">{formatWhen(new Date(u.at), now, tz)}</p></li>)}
        </ul>
      )}
      <LinkButton href="/me/reports" tone="secondary" className="mt-6">All my reports</LinkButton>
    </>
  );
}
