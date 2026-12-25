import Link from "next/link";
import { notFound } from "next/navigation";
import { EventIcon } from "@/components/EventIcon";
import { LogEditForm } from "@/components/LogEditForm";
import { Card, Notice, PageTitle, SectionTitle } from "@/components/ui";
import { activityDetail, activityLine, amountText } from "@/lib/format";
import { formatWhen, toLocalInput } from "@/lib/time";
import type { Unit } from "@/lib/types";
import { withUser } from "@/server/db";
import { getLog, logRevisions } from "@/server/domain/logs";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Care log" };

export default async function LogPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireMember();
  const m = viewer.membership;
  const { id } = await params;
  const now = new Date();
  const data = await withUser(await sessionToken(), async (tx) => {
    const log = await getLog(tx, id).catch(() => null);
    return log ? { log, revisions: await logRevisions(tx, id) } : null;
  });
  if (!data) notFound();
  const { log, revisions } = data;
  const canEdit = log.authorId === viewer.userId || m.role === "moderator";
  const detail = activityDetail(log);
  return (
    <>
      <PageTitle eyebrow={<Link href={`/cats/${log.catId}`} className="underline underline-offset-4">← {log.catName}</Link>} title="Care log" />
      <Card>
        <div className="flex gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-apricot-100 text-ember-700"><EventIcon type={log.eventType} /></span>
          <div className="min-w-0">
            <p className="text-lg font-semibold [overflow-wrap:anywhere]">{activityLine(log)}</p>
            {detail ? <p className="text-cocoa-700">{detail}</p> : null}
            {log.note ? <p className="text-cocoa-700 [overflow-wrap:anywhere]">“{log.note}”</p> : null}
            <p className="mt-1 text-sm text-cocoa-500">
              Happened {formatWhen(new Date(log.occurredAt), now, m.timeZone)} · recorded {formatWhen(new Date(log.recordedAt), now, m.timeZone)}
              {log.source !== "manual" && log.source !== "seed" ? " · via smart log, reviewed by the author" : ""}
            </p>
          </div>
        </div>
      </Card>

      <SectionTitle>{canEdit ? "Fix a mistake" : "Changes"}</SectionTitle>
      {canEdit ? (
        <LogEditForm log={log} localTime={toLocalInput(new Date(log.occurredAt), m.timeZone)} nowLocal={toLocalInput(now, m.timeZone)} timeZoneLabel={m.timeZone} />
      ) : (
        <Notice>Only {log.authorName} or a moderator can correct or remove this log. If it looks wrong, let them know.</Notice>
      )}

      <SectionTitle>Edit history</SectionTitle>
      {revisions.length === 0 ? <p className="text-cocoa-700">No changes since this was recorded.</p> : (
        <ol className="space-y-2">
          {revisions.map((r, i) => {
            const b = r.before as { amount?: number | null; unit?: Unit | null; note?: string | null; occurred_at?: string };
            return (
              <li key={i} className="rounded-2xl bg-surface p-3 ring-1 ring-cream-200">
                <p className="font-semibold">{r.action === "correct" ? "Corrected" : r.action === "void" ? "Removed" : "Restored"} by {r.editedByName} · {formatWhen(new Date(r.editedAt), now, m.timeZone)}</p>
                {r.reason ? <p className="text-cocoa-700 [overflow-wrap:anywhere]">Reason: {r.reason}</p> : null}
                {r.action === "correct" ? (
                  <p className="text-sm text-cocoa-500">Before: {[amountText(b.amount ?? null, b.unit ?? null), b.occurred_at ? formatWhen(new Date(b.occurred_at), now, m.timeZone) : null, b.note ? `“${b.note}”` : null].filter(Boolean).join(" · ") || "no amount or note"}</p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
