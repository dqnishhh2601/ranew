import { notFound, redirect } from "next/navigation";
import { LogCareForm, type RecentLine } from "@/components/LogCareForm";
import { PageTitle } from "@/components/ui";
import { activityDetail, activityLine } from "@/lib/format";
import { formatAgo, toLocalInput } from "@/lib/time";
import { EVENT_TYPES, type EventType } from "@/lib/types";
import { withUser } from "@/server/db";
import { getCat } from "@/server/domain/cats";
import { recentSimilar } from "@/server/domain/logs";
import { requireCaretaker, sessionToken } from "@/web/session";

export const metadata = { title: "Log care" };

export default async function LogCarePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ action?: string }> }) {
  const viewer = await requireCaretaker("log");
  const { id } = await params;
  const { action } = await searchParams;
  const now = new Date();
  const data = await withUser(await sessionToken(), async (tx) => {
    const cat = await getCat(tx, id, now).catch(() => null);
    if (!cat) return null;
    return { cat, recent: await recentSimilar(tx, cat.id, [...EVENT_TYPES], now) };
  });
  if (!data) notFound();
  if (data.cat.state === "merged") redirect(`/cats/${id}`);
  const recent: RecentLine[] = data.recent.map((l) => {
    const when = new Date(l.occurredAt);
    const detail = activityDetail(l);
    return {
      id: l.id, type: l.eventType, mine: l.authorId === viewer.userId, minutesAgo: Math.round((now.getTime() - when.getTime()) / 60_000),
      text: `${l.authorId === viewer.userId ? activityLine({ ...l, authorName: "You" }) : activityLine(l)} ${formatAgo(when, now)}${detail ? ` (${detail})` : ""}`,
    };
  });
  const preselect = EVENT_TYPES.includes(action as EventType) ? [action as EventType] : [];
  return (
    <>
      <PageTitle title="Log care" />
      <LogCareForm cat={{ id: data.cat.id, name: data.cat.name, portraitPhotoId: data.cat.portraitPhotoId }}
        timeZoneLabel={viewer.membership.timeZone} nowLocal={toLocalInput(now, viewer.membership.timeZone)} recent={recent}
        initial={{ actions: preselect }} cancelHref={`/cats/${data.cat.id}`} />
    </>
  );
}
