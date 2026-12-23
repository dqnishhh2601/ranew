import Link from "next/link";
import { CalendarDays, MessageSquareWarning, ScanSearch, SquarePen } from "lucide-react";
import { ActivityList } from "@/components/ActivityList";
import { CatPortrait } from "@/components/CatPortrait";
import { FollowUpCard } from "@/components/FollowUpCard";
import { DailySummaryCard } from "@/components/DailySummaryCard";
import { templateSummary } from "@/server/ai/summary";
import { aiEnabled } from "@/server/ai/worker";
import { StatusChip } from "@/components/status";
import { Card, Chip, EmptyState, LinkButton, PageTitle, SectionTitle } from "@/components/ui";
import { reasonText, type Reason } from "@/lib/status";
import { formatAgo, formatWhen, localParts } from "@/lib/time";
import { withUser } from "@/server/db";
import { loadToday, type CatWithStatus } from "@/server/domain/today";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Today" };

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default async function HomePage() {
  const viewer = await requireMember();
  const m = viewer.membership;
  const now = new Date();
  const today = await withUser(await sessionToken(), (tx) => loadToday(tx, now, m));
  const p = localParts(now, m.timeZone);
  const { summary } = today;
  const reasonCounts: [Reason, string][] = [
    ["follow_up_open", `${summary.byReason.follow_up_open} with an open follow-up`],
    ["not_seen", `${summary.byReason.not_seen} not seen lately`],
    ["no_feed_today", `${summary.byReason.no_feed_today} with no feeding logged today`],
  ];

  return (
    <>
      <PageTitle
        eyebrow={<span className="inline-flex flex-wrap items-center gap-2">{m.neighbourhoodName}{m.isDemo ? <Chip className="bg-dusk-100 text-dusk-700 normal-case tracking-normal">Fictional demo data</Chip> : null}</span>}
        title="Today"
      >
        <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4" aria-hidden="true" />{DAYS[p.weekday]} {p.d} {MONTHS[p.m - 1]} · Hello, {viewer.displayName}</span>
      </PageTitle>

      <Card as="section" className="bg-white">
        <h2 className="sr-only">Summary</h2>
        {summary.totalCats === 0 ? (
          <p className="text-lg">No cats here yet. Add the first one to start a shared record.</p>
        ) : (
          <>
            <p className="font-display text-xl font-semibold leading-snug" data-testid="summary-headline">
              {summary.attention === 0
                ? `All ${summary.totalCats} cats have a feeding and a recent sighting on record today.`
                : `${summary.attention} of ${summary.totalCats} cats could use a neighbour's attention.`}
            </p>
            {summary.attention > 0 ? (
              <ul className="mt-2 space-y-0.5 text-cocoa-700" data-testid="summary-reasons">
                {reasonCounts.filter(([r]) => summary.byReason[r] > 0).map(([r, text]) => <li key={r}>· {text}</li>)}
              </ul>
            ) : null}
            <DailySummaryCard initial={templateSummary(today, "").lines} revision={today.revision} aiEnabled={aiEnabled()} />
            <p className="mt-2 text-sm text-cocoa-500">
              A cat can appear under more than one reason. These are records, not diagnoses — a missing log doesn&apos;t mean a cat went hungry.
            </p>
          </>
        )}
      </Card>

      <div className="mt-4 grid grid-cols-3 gap-2">
        <QuickLink href="/cats?pick=log" icon={<SquarePen className="size-5" aria-hidden="true" />} label="Log care" primary />
        <QuickLink href="/identify" icon={<ScanSearch className="size-5" aria-hidden="true" />} label="Identify" />
        <QuickLink href="/report" icon={<MessageSquareWarning className="size-5" aria-hidden="true" />} label="Report concern" />
      </div>

      <SectionTitle id="attention">Needs attention</SectionTitle>
      {today.attention.length === 0 ? (
        <EmptyState title="Nothing waiting right now">Every cat has a feeding and a recent sighting on record. New observations will show here.</EmptyState>
      ) : (
        <ul className="space-y-3" aria-labelledby="attention">
          {today.attention.map((cat) => (
            <PriorityCard key={cat.id} cat={cat} now={now} tz={m.timeZone} notSeenHours={m.notSeenHours}
              followUps={today.followUps.filter((f) => f.catId === cat.id)} viewerId={viewer.userId} isModerator={m.role === "moderator"} />
          ))}
        </ul>
      )}

      <SectionTitle action={<Link href="/cats" className="py-2 text-sm font-semibold text-ember-700 underline underline-offset-4">All cats</Link>}>Recent activity</SectionTitle>
      {today.activity.length === 0 ? (
        <EmptyState title="No sightings yet">Be the first to add one.</EmptyState>
      ) : (
        <Card className="py-1"><ActivityList items={today.activity} now={now} timeZone={m.timeZone} /></Card>
      )}
    </>
  );
}

function QuickLink({ href, icon, label, primary }: { href: string; icon: React.ReactNode; label: string; primary?: boolean }) {
  return (
    <LinkButton href={href} tone={primary ? "primary" : "secondary"} className="min-h-16 flex-col gap-1 px-2 text-center text-sm leading-tight">
      {icon}
      {label}
    </LinkButton>
  );
}

function PriorityCard({ cat, now, tz, notSeenHours, followUps, viewerId, isModerator }: {
  cat: CatWithStatus; now: Date; tz: string; notSeenHours: number;
  followUps: import("@/lib/types").FollowUpItem[]; viewerId: string; isModerator: boolean;
}) {
  const s = cat.status;
  const primary = s.reasons[0];
  const why: string[] = [];
  if (s.reasons.includes("not_seen")) {
    why.push(cat.lastSeenAt ? `Last confirmed sighting ${formatWhen(new Date(cat.lastSeenAt), now, tz)}.` : "No sighting has been recorded yet.");
    if (cat.lastFedAt && s.fedToday) why.push(`Food was left ${formatWhen(new Date(cat.lastFedAt), now, tz)} without seeing ${cat.name}.`);
  }
  if (s.reasons.includes("no_feed_today")) {
    why.push(cat.lastFedAt
      ? `No feeding logged today. Last fed ${formatWhen(new Date(cat.lastFedAt), now, tz)}${cat.lastFedBy ? ` by ${cat.lastFedBy}` : ""}.`
      : "No feeding has been logged yet.");
  }
  const next = primary === "not_seen"
    ? { href: `/cats/${cat.id}/log?action=seen`, label: `I saw ${cat.name}` }
    : primary === "no_feed_today"
      ? { href: `/cats/${cat.id}/log?action=fed`, label: "Log a feeding" }
      : null;
  return (
    <Card as="li" className="rise">
      <div className="flex gap-3">
        <Link href={`/cats/${cat.id}`} className="shrink-0" aria-label={`Open ${cat.name}'s profile`}>
          <CatPortrait photoId={cat.portraitPhotoId} name={cat.name} className="size-20 rounded-2xl" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-lg font-semibold [overflow-wrap:anywhere]"><Link href={`/cats/${cat.id}`}>{cat.name}</Link></h3>
            <StatusChip status={s.status} />
          </div>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {s.reasons.map((r) => <li key={r}><Chip className="bg-cream-100 text-cocoa-700 ring-1 ring-inset ring-cream-300">{reasonText(r, s, notSeenHours)}</Chip></li>)}
          </ul>
        </div>
      </div>
      {why.length ? <p className="mt-3 text-cocoa-700">{why.join(" ")}</p> : null}
      {followUps.length ? (
        <div className="mt-3 space-y-2">
          {followUps.map((f) => <FollowUpCard key={f.id} item={f} viewerId={viewerId} isModerator={isModerator} when={formatAgo(new Date(f.createdAt), now)} showCat={false} />)}
        </div>
      ) : null}
      {next ? <LinkButton href={next.href} tone={followUps.length ? "secondary" : "primary"} className="mt-3 w-full">{next.label}</LinkButton> : null}
    </Card>
  );
}
