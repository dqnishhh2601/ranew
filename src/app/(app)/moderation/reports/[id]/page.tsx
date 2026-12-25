import Link from "next/link";
import { notFound } from "next/navigation";
import { EyeOff, MapPin } from "lucide-react";
import { ReportMessage, ReportWorkflow } from "@/components/ModerationBits";
import { CheckChip, GuestChip, ReportStatusChip, ReportTypeChip } from "@/components/ReportBits";
import { ReportCheck } from "@/components/ReportCheck";
import { Card, Notice, PageTitle, SectionTitle } from "@/components/ui";
import { formatWhen } from "@/lib/time";
import { REPORT_STATUS_LABEL, type ReportStatus } from "@/lib/types";
import { withUser } from "@/server/db";
import { getReport } from "@/server/domain/reports";
import { requireModerator, sessionToken } from "@/web/session";

export const metadata = { title: "Report" };
const UUID = /^[0-9a-f-]{36}$/i;

export default async function ModerationReportPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireModerator();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const r = await withUser(await sessionToken(), (tx) => getReport(tx, id));
  if (!r || !r.viewerIsModerator) notFound();
  const now = new Date();
  const tz = viewer.membership.timeZone;
  const when = (iso: string) => formatWhen(new Date(iso), now, tz);
  return (
    <>
      <p className="mb-2"><Link href="/moderation" className="inline-flex min-h-12 items-center font-semibold text-ember-700 underline">← Moderation</Link></p>
      <PageTitle title="Private report"><span className="flex flex-wrap items-center gap-1.5"><ReportStatusChip status={r.status} /><ReportTypeChip type={r.type} urgency={r.urgency} />{r.fromGuest ? <GuestChip /> : null}</span></PageTitle>
      <Notice tone="info" className="mb-4">Confidential. Don&apos;t copy this into notes, captions or any shared page. Ranew never contacts authorities automatically.</Notice>

      <Card className="bg-surface">
        <h2 className="font-semibold">What the reporter chose to send</h2>
        <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]" data-testid="mod-report-text">{r.reviewed}</p>
        {r.descriptionSource !== "original" ? (
          <details className="mt-2">
            <summary className="min-h-12 cursor-pointer py-3 font-semibold text-ember-700">Original wording ({r.descriptionSource === "template" ? "judgement words were removed" : "wording help was used"})</summary>
            <p className="whitespace-pre-wrap text-cocoa-700 [overflow-wrap:anywhere]">{r.original}</p>
          </details>
        ) : null}
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-cocoa-700">
          <dt className="font-semibold">Sent</dt><dd>{when(r.submittedAt)}</dd>
          {r.observedAt ? (<><dt className="font-semibold">Observed</dt><dd>{when(r.observedAt)}</dd></>) : null}
          {r.catName && r.catId ? (<><dt className="font-semibold">Cat</dt><dd><Link href={`/cats/${r.catId}`} className="underline">{r.catName}</Link></dd></>) : null}
          {r.zoneName ? (<><dt className="font-semibold">Area</dt><dd>{r.zoneName}</dd></>) : null}
        </dl>
        <div className="mt-3 rounded-2xl bg-cream-100 p-3 border border-line" data-testid="mod-report-location">
          {r.preciseLocation ? (
            <p className="flex gap-2"><MapPin className="mt-0.5 size-5 shrink-0 text-ember-700" aria-hidden="true" /><span><span className="font-semibold">Exact place:</span> <span className="[overflow-wrap:anywhere]">{r.preciseLocation}</span></span></p>
          ) : r.locationHidden ? (
            <p className="flex gap-2 text-cocoa-700"><EyeOff className="mt-0.5 size-5 shrink-0" aria-hidden="true" /><span>If the reporter gave an exact place, it is hidden from you: it is only shown to moderators who are also verified caretakers.</span></p>
          ) : <p className="text-cocoa-700">The reporter didn&apos;t give an exact place.</p>}
        </div>
        {r.evidence.length ? (
          <div className="mt-3 flex flex-wrap gap-2" data-testid="mod-report-evidence">
            {/* eslint-disable-next-line @next/next/no-img-element -- private evidence, served by an access-checked route */}
            {r.evidence.map((e) => <a key={e} href={`/api/evidence/${e}`} target="_blank" rel="noreferrer"><img src={`/api/evidence/${e}`} alt="Photo attached by the reporter" className="size-28 rounded-xl bg-cream-200 object-cover" /></a>)}
          </div>
        ) : null}
      </Card>

      {r.fromGuest ? (
        <>
          <SectionTitle>Caretaker check</SectionTitle>
          {r.type === "possible_abuse" ? (
            <p className="text-cocoa-700" data-testid="mod-check-none">From a guest. A &ldquo;possible abuse&rdquo; report is not shown to caretakers: it stays with moderators.</p>
          ) : (
            <div data-testid="mod-check">
              <p className="flex flex-wrap items-center gap-1.5"><CheckChip check={r.check} showName />{r.check.at ? <span className="text-sm text-cocoa-700">{when(r.check.at)}</span> : null}</p>
              <p className="mt-1 text-sm text-cocoa-700">From a guest, so this neighbourhood&apos;s verified caretakers can read it and take it. The guest is told each step.</p>
              <ReportCheck id={r.id} check={r.check} closed={r.status === "closed"} canRelease />
            </div>
          )}
        </>
      ) : null}

      <SectionTitle>Next step</SectionTitle>
      <ReportWorkflow id={r.id} status={r.status} version={r.version} />

      <SectionTitle>History</SectionTitle>
      <ol className="space-y-2" data-testid="report-history">
        {r.history.map((h, i) => (
          <li key={i} className="rounded-2xl bg-surface p-3 ring-1 ring-cream-200">
            <p><span className="font-semibold">{h.from ? `${REPORT_STATUS_LABEL[h.from as ReportStatus]} → ` : ""}{REPORT_STATUS_LABEL[h.to as ReportStatus]}</span> <span className="text-cocoa-700">· {h.from ? h.actor : r.fromGuest ? "Guest" : "Reporter"} · {when(h.at)}</span></p>
            <p className="text-cocoa-700 [overflow-wrap:anywhere]">{h.reason}</p>
          </li>
        ))}
      </ol>

      <SectionTitle>Updates sent to the reporter</SectionTitle>
      {r.updates_list.length ? <ul className="mb-3 space-y-2">{r.updates_list.map((u, i) => <li key={i} className="rounded-2xl bg-sage-100 p-3"><p className="[overflow-wrap:anywhere]">{u.body}</p><p className="text-sm text-cocoa-700">{when(u.at)}</p></li>)}</ul> : <p className="mb-3 text-cocoa-700">None yet.</p>}
      <ReportMessage id={r.id} kind="update" />

      <SectionTitle>Internal notes</SectionTitle>
      {r.notes.length ? <ul className="mb-3 space-y-2" data-testid="report-notes">{r.notes.map((n, i) => <li key={i} className="rounded-2xl bg-dusk-100 p-3"><p className="[overflow-wrap:anywhere]">{n.body}</p><p className="text-sm text-cocoa-700">{n.author} · {when(n.at)}</p></li>)}</ul> : <p className="mb-3 text-cocoa-700">None yet.</p>}
      <ReportMessage id={r.id} kind="note" />
    </>
  );
}
