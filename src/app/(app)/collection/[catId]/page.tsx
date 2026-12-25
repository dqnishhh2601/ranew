// One cat's card, for a member or a guest, with the plain reasons it looks the way it does.
// Everything shown is derived by the database from valid records at the moment of the request.
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Check, ChevronRight } from "lucide-react";
import { CardStyles, CollectCard } from "@/components/collect/CollectCard";
import { NextDayButton } from "@/components/collect/GuestTask";
import { Reveal } from "@/components/collect/Reveal";
import { StageCompare } from "@/components/collect/StageCompare";
import { FictionTag, GameTitle } from "@/components/collect/bits";
import { RemoveStampButton } from "@/components/fieldbook/FieldbookControls";
import { OfflineNote } from "@/components/fieldbook/forms";
import { LinkButton, cx } from "@/components/ui";
import { celebrates, chapterName, dateLabel, FRIEND_DAYS, historyLine, storyFor, TASK_KIND_LABEL, type HistoryEntry } from "@/lib/fieldbook";
import { GUEST_TASK_KIND, GUEST_TASK_KIND_LABEL, storyDayLabel, type GuestTaskSeq } from "@/lib/guestGame";
import { withUser } from "@/server/db";
import { gameActive, loadCard } from "@/server/domain/collection";
import { cardHistory, catTasks } from "@/server/domain/fieldbook";
import { guestStory, guestTaskOpen } from "@/server/domain/guestGame";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Card" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The single sentence under the card: the most recent record that the card's look is built from. */
function whyLine(history: HistoryEntry[], name: string): string | null {
  const latest = history.filter((h) => h.counted).sort((a, b) => b.at.localeCompare(a.at))[0];
  return latest ? historyLine(latest, name).text : null;
}

export default async function CardPage({ params, searchParams }: { params: Promise<{ catId: string }>; searchParams: Promise<{ from?: string }> }) {
  const viewer = await requireMember();
  const { catId } = await params;
  if (!UUID.test(catId)) notFound();
  const fresh = (await searchParams).from === "stamp";
  const guest = viewer.isGuest;

  const data = await withUser(await sessionToken(), async (tx) => {
    if (!(await gameActive(tx, guest))) return { active: false as const };
    const card = await loadCard(tx, guest, catId);
    if (!card) return { active: true as const, card: null };
    if (guest) return { active: true as const, card, history: [], open: [], story: await guestStory(tx), next: card.stage === "browse" ? null : await guestTaskOpen(tx, card.catId) };
    return { active: true as const, card, history: await cardHistory(tx, card.catId), open: await catTasks(tx, card.catId), story: null, next: null };
  });
  if (!data.active) redirect("/collection");
  if (!data.card) notFound();
  const { card, history, open, story, next } = data;
  // A merged profile's card lives on the profile it was merged into.
  if (card.catId !== catId) redirect(`/collection/${card.catId}`);

  const back = { href: "/collection", label: "Back to your collection" };
  const lifeStory = storyFor(card);
  const why = whyLine(history, card.name);

  if (card.stage === "browse") {
    return (
      <div data-petrol>
        <GameTitle title={`No card for ${card.name} yet`} back={back} />
        <OfflineNote />
        <section className="mx-auto max-w-md text-center" data-testid="fieldbook-nocard" data-pending={card.pending}>
          {card.pending > 0
            ? <p data-testid="fieldbook-pending">Your answer is waiting for a neighbour to review it. Nothing changes here until someone other than you has confirmed it.</p>
            : guest
              ? <p>A card starts when you choose {card.name} in Scan and save a sighting. Looking at a photo, or scanning one, earns nothing by itself.</p>
              : <p>A card starts when you save a sighting of {card.name} you made yourself, or when a neighbour confirms help you gave with a request about {card.name}.</p>}
          <div className="mt-5 flex flex-col gap-3">
            {guest ? <LinkButton href={`/scan?meet=${card.catId}`}>Meet {card.name}</LinkButton> : null}
            {card.catState === "active" ? <LinkButton href={`/cats/${card.catId}`} tone="secondary">Open {card.name}&apos;s profile</LinkButton> : null}
          </div>
        </section>
        <MemberRequests open={open} name={card.name} />
      </div>
    );
  }

  const view = { id: card.catId, name: card.name, stage: card.stage, base: card.base, metOn: card.metOn, portraitPhotoId: card.portraitPhotoId, portraitFocus: card.portraitFocus };
  const done = guest ? Math.max(0, (next?.reason === "complete" ? 3 : (next?.seq ?? 1) - 1)) : 0;
  const helpHref = guest ? `/collection/${card.catId}/help` : "#help";

  return (
    <div data-petrol>
      <CardStyles />
      <OfflineNote />
      {fresh && celebrates(card) ? (
        <div className="relative pt-1">
          <Link href="/collection" aria-label="Back to your collection" className="absolute left-0 top-0 z-10 flex size-12 items-center justify-center rounded-full hover:bg-cream-100"><ArrowLeft className="size-6" aria-hidden="true" /></Link>
          <Reveal card={view} base={card.base}
            line={guest ? `You met ${card.name}. This card is yours, in this browser only.` : `You met ${card.name}. Only you see this card.`}>
            {card.stage !== "friend" && (guest || open.length) ? <LinkButton href={helpHref} data-testid="help-cat">Help {card.name}</LinkButton> : null}
            <LinkButton href="/collection" tone="secondary" data-testid="view-collection">View collection</LinkButton>
          </Reveal>
        </div>
      ) : (
        <>
          <GameTitle title={chapterName(card.stage, card.base)} back={back}>
            {guest ? <FictionTag>Guest · fictional demo</FictionTag> : null}
          </GameTitle>
          <h2 className="sr-only">{card.name}&apos;s card</h2>
          <div className="mx-auto w-full max-w-[19rem]"><CollectCard card={view} /></div>
        </>
      )}

      <div className="mx-auto mt-5 max-w-md">
        <section aria-labelledby="why-title">
          <h2 id="why-title" className="font-display text-xl font-semibold">Why the card looks like this</h2>
          {why ? <p className="mt-1" data-testid="fieldbook-why">{why}</p> : null}
          {guest ? (
            <p className="mt-1" data-testid="fieldbook-why">
              {card.stage === "met" ? `You chose ${card.name} and saved a sighting${card.metOn ? ` on ${dateLabel(card.metOn)}` : ""}. Seeing ${card.name} again changes nothing.`
                : card.stage === "helping" ? `You met ${card.name}, then finished ${done} of 3 demo tasks. Each was checked by a simulated moderator.`
                : `You met ${card.name} and finished all three demo tasks on three different story days.`}
            </p>
          ) : null}
          {card.base === "introduced" ? <p className="mt-1 text-muted">This card began with help from a distance, so it says Introduced. It will say Met once you save a sighting of your own.</p> : null}
          {!guest && card.stage === "helping" ? (
            <p className="mt-1 text-muted">
              Confirmed help on {card.contributions} {card.contributions === 1 ? "day" : "different days"} so far. The drawing is finished after {FRIEND_DAYS} different days, whenever that happens to be.
            </p>
          ) : null}
          {card.pending > 0 ? <p className="mt-1" data-testid="fieldbook-pending">One answer is waiting for a neighbour to review it.</p> : null}
          {card.catState === "merged" ? <p className="mt-1 text-muted">This profile was merged into another one.</p> : null}
        </section>

        {guest && story ? (
          <section aria-labelledby="help-title" id="help" className="mt-6 border-t border-hairline pt-5" data-testid="guest-progress" data-done={done}>
            <h2 id="help-title" className="font-display text-xl font-semibold">Help {card.name}</h2>
            <p className="mt-1 text-muted">{storyDayLabel(story.day)}. Three short tasks, one per story day. No real cat is involved.</p>
            <ol className="mt-3 space-y-2">
              {([1, 2, 3] as GuestTaskSeq[]).map((n) => (
                <li key={n} className="flex min-h-12 items-center gap-3 rounded-2xl border border-hairline px-3 py-2">
                  <span aria-hidden="true" className={cx("flex size-8 shrink-0 items-center justify-center rounded-full border-2 font-semibold", n <= done ? "border-gold bg-gold text-petrol-900" : "border-line")}>
                    {n <= done ? <Check className="size-5" strokeWidth={3} /> : n}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{GUEST_TASK_KIND_LABEL[GUEST_TASK_KIND[n]]}</span>
                    <span className="block text-sm text-muted">{n <= done ? "Done, simulated review passed" : n === done + 1 ? (next?.available ? "Ready now" : "Next story day") : "Later"}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div className="mt-4">
              {next?.available ? (fresh && celebrates(card) ? null : <LinkButton href={helpHref} className="w-full" data-testid="help-cat">Help {card.name}</LinkButton>)
                : next?.reason === "done_today" && story.canAdvance ? <NextDayButton catId={card.catId} day={story.day} />
                : next?.reason === "complete" ? <p className="font-semibold" data-testid="card-complete">All three tasks are done. This card is complete.</p> : null}
            </div>
          </section>
        ) : null}

        {card.stage === "friend" ? (
          <section aria-labelledby="story-title" className="mt-6 border-t border-hairline pt-5" data-testid="fieldbook-story" data-approved-bio={lifeStory.approvedBio}>
            <h2 id="story-title" className="font-display text-xl font-semibold">{lifeStory.approvedBio ? `${card.name}'s story` : `What the profile says`}</h2>
            <p className="mt-1 whitespace-pre-line [overflow-wrap:anywhere]">{lifeStory.text}</p>
            {guest ? <p className="mt-1 text-sm text-muted">A fictional profile, written for the demo.</p>
              : lifeStory.approvedBio ? <p className="mt-1 text-sm text-muted">Written from the profile and approved by a neighbour.</p>
              : <p className="mt-1 text-sm text-muted">No story has been approved for {card.name} yet, so this is the profile as it stands.</p>}
          </section>
        ) : null}

        <StageCompare card={view} />
        <MemberRequests open={open} name={card.name} />

        {history.length ? (
          <section aria-labelledby="history-title" className="mt-6 border-t border-hairline pt-5">
            <h2 id="history-title" className="font-display text-xl font-semibold">Why this changed</h2>
            <ol className="mt-1 divide-y divide-hairline" data-testid="fieldbook-history">
              {history.map((h, i) => {
                const line = historyLine(h, card.name);
                return (
                  <li key={i} className="py-3" data-kind={h.kind} data-counted={h.counted}>
                    <p className={cx(line.tone === "counted" && "font-semibold")}>{line.text}</p>
                    {h.taskTitle ? <p className="text-sm text-muted [overflow-wrap:anywhere]">{h.taskTitle}</p> : null}
                    {h.reason && line.tone === "changed" ? <p className="text-sm text-muted [overflow-wrap:anywhere]">Reason given: {h.reason}</p> : null}
                    <p className="text-sm text-muted">{dateLabel(h.localDate)}</p>
                  </li>
                );
              })}
            </ol>
          </section>
        ) : null}

        <div className="mt-6 flex flex-col gap-3 border-t border-hairline pt-5">
          {card.catState === "active" ? <LinkButton href={`/cats/${card.catId}`} tone="secondary" className="w-full">Open {card.name}&apos;s profile</LinkButton> : null}
          {!guest && card.met ? <RemoveStampButton catId={card.catId} name={card.name} /> : null}
        </div>
      </div>
    </div>
  );
}

function MemberRequests({ open, name }: { open: { id: string; title: string; kind: keyof typeof TASK_KIND_LABEL }[]; name: string }) {
  if (!open.length) return null;
  return (
    <section aria-labelledby="open-title" id="help" className="mx-auto mt-6 max-w-md border-t border-hairline pt-5">
      <h2 id="open-title" className="font-display text-xl font-semibold">Requests about {name}</h2>
      <p className="mt-1 text-muted">Do one, and a different neighbour reviews it. Feeding is never one of them.</p>
      <ul className="mt-1 divide-y divide-hairline">
        {open.map((t) => (
          <li key={t.id}>
            <Link href={`/tasks/${t.id}`} className="flex min-h-12 items-center justify-between gap-3 py-3">
              <span className="min-w-0"><span className="block font-semibold [overflow-wrap:anywhere]">{t.title}</span><span className="block text-sm text-muted">{TASK_KIND_LABEL[t.kind]}</span></span>
              <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
