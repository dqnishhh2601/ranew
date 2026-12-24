import Link from "next/link";
import { ReportForm } from "@/components/ReportForm";
import { PageTitle } from "@/components/ui";
import { toLocalInput } from "@/lib/time";
import { writingHelpEnabled } from "@/server/ai/worker";
import { withUser } from "@/server/db";
import { listCats, listZones } from "@/server/domain/cats";
import { requireCaretaker, sessionToken } from "@/web/session";

export const metadata = { title: "Report a concern" };

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ cat?: string }> }) {
  const viewer = await requireCaretaker("report");
  const sp = await searchParams;
  const now = new Date();
  const { cats, zones } = await withUser(await sessionToken(), async (tx) => ({ cats: await listCats(tx, now), zones: await listZones(tx) }));
  return (
    <>
      <PageTitle title="Report a concern">Tell this neighbourhood&apos;s moderators something privately.</PageTitle>
      <p className="-mt-2 mb-5 text-muted" data-testid="report-who-sees">
        Only you and this neighbourhood&apos;s moderators can read a report. It never appears on the map, a profile, the feed or anywhere else neighbours can see, and Ranew does not contact any authority.{" "}
        <Link href="/me#how" className="font-semibold text-terracotta underline underline-offset-4">How Ranew helps</Link>
      </p>
      <ReportForm cats={cats.map((c) => ({ id: c.id, name: c.name }))} zones={zones} initialCatId={cats.some((c) => c.id === sp.cat) ? sp.cat! : null}
        nowLocal={toLocalInput(now, viewer.membership.timeZone)} timeZoneLabel={viewer.membership.timeZone} aiEnabled={writingHelpEnabled()} />
    </>
  );
}
