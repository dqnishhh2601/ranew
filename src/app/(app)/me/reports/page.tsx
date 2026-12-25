import Link from "next/link";
import { ReportStatusChip, ReportTypeChip } from "@/components/ReportBits";
import { EmptyState, LinkButton, PageTitle } from "@/components/ui";
import { formatWhen } from "@/lib/time";
import { withUser } from "@/server/db";
import { myReports } from "@/server/domain/reports";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "My reports" };

export default async function MyReportsPage() {
  const viewer = await requireMember();
  const guest = viewer.isGuest;
  const now = new Date();
  const reports = await withUser(await sessionToken(), (tx) => myReports(tx));
  return (
    <>
      <PageTitle title="My reports">{guest ? "Reports you've sent from this browser, and what the caretakers told you. Kept here until your guest session ends." : <>Private reports you&apos;ve sent. Only you and moderators can see them.</>}</PageTitle>
      {reports.length === 0 ? (
        <EmptyState title="You haven't sent any reports" action={<LinkButton href="/report">Report a concern</LinkButton>}>{guest ? "If you see something worrying, you can tell the caretakers here. No account needed." : "If you see something worrying, you can tell moderators privately."}</EmptyState>
      ) : (
        <ul className="space-y-3" data-testid="my-reports">
          {reports.map((r) => (
            <li key={r.id}>
              <Link href={`/me/reports/${r.id}`} className="block rounded-[var(--radius-card)] bg-surface p-4 border border-hairline hover:bg-cream-100">
                <span className="flex flex-wrap items-center gap-1.5"><ReportStatusChip status={r.status} /><ReportTypeChip type={r.type} urgency={r.urgency} /></span>
                <span className="mt-2 block [overflow-wrap:anywhere]">{r.excerpt}{r.excerpt.length >= 140 ? "…" : ""}</span>
                <span className="mt-1 block text-sm text-cocoa-700">Sent {formatWhen(new Date(r.submittedAt), now, viewer.membership.timeZone)}{r.updates ? ` · ${r.updates} update${r.updates === 1 ? "" : "s"} from ${guest ? "caretakers" : "moderators"}` : ""}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
