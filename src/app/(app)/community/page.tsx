// Community: what the neighbourhood is doing together. The weekly list, requests, shared photos and recent care.
// No rankings and no per-person totals. A guest sees a simulated week for their own fictional demo, labelled as such.
import Link from "next/link";
import { Check, ChevronRight, ClipboardCheck, Images, ListChecks, MessageSquareWarning } from "lucide-react";
import { FictionTag, GameTitle } from "@/components/collect/bits";
import { YishunTogether } from "@/components/fieldbook/YishunTogether";
import { cx } from "@/components/ui";
import { EVENT_LABEL } from "@/lib/types";
import { guestTogether } from "@/lib/guestGame";
import { formatSince } from "@/lib/time";
import { withUser } from "@/server/db";
import { gameActive } from "@/server/domain/collection";
import { listTasks, pendingReviewCount, yishunTogether } from "@/server/domain/fieldbook";
import { guestStory } from "@/server/domain/guestGame";
import { recentActivity } from "@/server/domain/logs";
import { guestReportsWaiting } from "@/server/domain/reports";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Community" };

function Row({ href, icon: Icon, title, text, testId }: { href: string; icon: typeof Images; title: string; text: string; testId?: string }) {
  return (
    <li>
      <Link href={href} className="flex min-h-16 items-center gap-3 py-3" data-testid={testId}>
        <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-surface text-gold"><Icon className="size-6" /></span>
        <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span><span className="block text-sm text-muted">{text}</span></span>
        <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
      </Link>
    </li>
  );
}

export default async function CommunityPage() {
  const viewer = await requireMember();
  const guest = viewer.isGuest;
  const place = viewer.membership.neighbourhoodName;
  const isMod = viewer.membership.role === "moderator";
  const canAnswer = !guest && (isMod || viewer.membership.verification === "verified");
  const now = new Date();

  const data = await withUser(await sessionToken(), async (tx) => {
    const game = await gameActive(tx, guest);
    const activity = await recentActivity(tx, now, 8);
    if (guest) return { game, activity, story: game ? await guestStory(tx) : null, together: null, open: 0, mine: 0, toReview: 0, guestReports: 0 };
    const tasks = await listTasks(tx);
    return {
      game, activity, story: null,
      together: game ? await yishunTogether(tx) : null,
      open: tasks.active.filter((t) => t.status === "open").length,
      mine: tasks.active.filter((t) => t.claimedBy === viewer.userId).length,
      toReview: isMod ? await pendingReviewCount(tx) : 0,
      guestReports: canAnswer ? await guestReportsWaiting(tx) : 0,
    };
  });
  const sim = data.story ? guestTogether(data.story.credits) : null;

  return (
    <div data-petrol>
      <GameTitle title="Community">{guest ? <FictionTag>Guest · fictional demo</FictionTag> : <>What {place} is doing together.</>}</GameTitle>
      <div className="mx-auto max-w-md">
        {sim ? (
          <section aria-labelledby="together-title" className="rounded-[1.5rem] border border-line bg-surface p-4" data-testid="guest-together" data-done={sim.done}>
            <h2 id="together-title" className="font-display text-xl font-semibold">{place} together</h2>
            <p className="mt-0.5"><FictionTag>Simulated week</FictionTag></p>
            <p className="mt-2" data-testid="together-line">{sim.line}</p>
            <div aria-hidden="true" className="mt-3 flex gap-2">
              {Array.from({ length: sim.goal }, (_, i) => (
                <span key={i} className={cx("flex size-9 items-center justify-center rounded-full border-2", i < sim.done ? "border-gold bg-gold text-petrol-900" : "border-line")}>
                  {i < sim.done ? <Check className="size-5" strokeWidth={3} /> : null}
                </span>
              ))}
            </div>
            <p className="mt-3 text-sm text-muted">A shared goal with no deadline and no ranking. In a real neighbourhood it counts requests that a different neighbour has checked.</p>
            <Link href="/collection" className="mt-1 inline-flex min-h-12 items-center gap-1 font-semibold underline underline-offset-4">Help a cat from your collection<ChevronRight className="size-5" aria-hidden="true" /></Link>
          </section>
        ) : data.together ? (
          <div className="rounded-[1.5rem] border border-line bg-surface p-4"><YishunTogether data={data.together} place={place} /></div>
        ) : null}

        <ul className="mt-5 divide-y divide-hairline border-y border-hairline">
          {guest ? (
            <>
              <Row href="/report" icon={MessageSquareWarning} title="Report a concern" testId="community-report" text="Tell the caretakers here what you saw. No account needed" />
              <Row href="/guest" icon={ListChecks} title="About the guest demo" text="What is fictional, what is kept, and for how long" />
            </>
          ) : (
            <>
              <Row href="/tasks" icon={ListChecks} title="Requests" testId="community-requests"
                text={data.open || data.mine ? [data.open ? `${data.open} open` : null, data.mine ? `${data.mine} in your hands` : null].filter(Boolean).join(" · ") : "Nothing is waiting right now"} />
              {canAnswer ? <Row href="/reports" icon={MessageSquareWarning} title="Neighbours' reports" testId="community-guest-reports" text={data.guestReports ? `${data.guestReports} waiting for a caretaker` : "Nothing is waiting"} /> : null}
              {isMod ? <Row href="/tasks/review" icon={ClipboardCheck} title="Answers to review" testId="community-review" text={data.toReview ? `${data.toReview} waiting for a second pair of eyes` : "Nothing is waiting"} /> : null}
            </>
          )}
          <Row href="/photos" icon={Images} title="Photos" testId="community-photos" text={guest ? "The demo's shared photo wall" : `Shared photos from ${place}`} />
        </ul>

        {data.activity.length ? (
          <section aria-labelledby="activity-title" className="mt-6">
            <h2 id="activity-title" className="font-display text-xl font-semibold">Recent care</h2>
            <ul className="mt-1 divide-y divide-hairline border-y border-hairline" data-testid="community-activity">
              {data.activity.map((a) => (
                <li key={a.id}>
                  <Link href={`/logs/${a.id}`} className="flex min-h-12 items-center justify-between gap-3 py-2">
                    <span className="min-w-0 [overflow-wrap:anywhere]">{a.catName} · {EVENT_LABEL[a.eventType]}{a.eventType !== "seen" && !a.directlySeen ? " (cat not seen)" : ""} · {a.authorName}</span>
                    <span className="shrink-0 text-sm text-muted">{formatSince(new Date(a.occurredAt), now, viewer.membership.timeZone)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
