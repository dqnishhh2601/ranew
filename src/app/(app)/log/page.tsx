import { SmartLog } from "@/components/SmartLog";
import type { RecentLine } from "@/components/LogCareForm";
import { EmptyState, LinkButton, PageTitle } from "@/components/ui";
import { activityDetail, activityLine } from "@/lib/format";
import { formatAgo, toLocalInput } from "@/lib/time";
import { withUser } from "@/server/db";
import { listCats } from "@/server/domain/cats";
import { recentActivity } from "@/server/domain/logs";
import { requireCaretaker, sessionToken } from "@/web/session";

export const metadata = { title: "Smart log" };

export default async function SmartLogPage() {
  const viewer = await requireCaretaker("log");
  const now = new Date();
  const { cats, recent } = await withUser(await sessionToken(), async (tx) => ({ cats: await listCats(tx, now), recent: await recentActivity(tx, now, 60) }));
  const recentByCat: Record<string, RecentLine[]> = {};
  for (const l of recent) {
    const when = new Date(l.occurredAt);
    const minutesAgo = Math.round((now.getTime() - when.getTime()) / 60_000);
    if (minutesAgo > 360 || l.voidedAt) continue;
    const detail = activityDetail(l);
    const mine = l.authorId === viewer.userId;
    (recentByCat[l.catId] ??= []).push({
      id: l.id, type: l.eventType, mine, minutesAgo,
      text: `${mine ? activityLine({ ...l, authorName: "You" }) : activityLine(l)} ${formatAgo(when, now)}${detail ? ` (${detail})` : ""}`,
    });
  }
  return (
    <>
      <PageTitle title="Smart log">Say or type what you did. Ranew drafts the log; you check it and save.</PageTitle>
      {cats.length === 0 ? (
        <EmptyState title="No cats yet" action={<LinkButton href="/cats/new">Add a cat</LinkButton>}>Add a cat to the field guide first, then you can log care for them.</EmptyState>
      ) : (
        <SmartLog cats={cats.map((c) => ({ id: c.id, name: c.name, portraitPhotoId: c.portraitPhotoId }))} recentByCat={recentByCat}
          nowLocal={toLocalInput(now, viewer.membership.timeZone)} timeZoneLabel={viewer.membership.timeZone} />
      )}
    </>
  );
}
