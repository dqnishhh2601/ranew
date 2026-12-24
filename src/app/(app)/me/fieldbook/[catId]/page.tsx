// One cat's card for the signed-in member, with the plain reasons it looks the way it does.
// Everything shown is derived by the database from valid records at the moment of the request.
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { FieldbookCard } from "@/components/fieldbook/FieldbookCard";
import { RemoveStampButton } from "@/components/fieldbook/FieldbookControls";
import { OfflineNote } from "@/components/fieldbook/forms";
import { LinkButton, cx } from "@/components/ui";
import { celebrates, chapterName, dateLabel, FRIEND_DAYS, historyLine, storyFor, TASK_KIND_LABEL, type HistoryEntry } from "@/lib/fieldbook";
import { withUser } from "@/server/db";
import { cardHistory, catTasks, fieldbookState, getCard } from "@/server/domain/fieldbook";
import { features } from "@/server/features";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Fieldbook card" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Back() {
  return (
    <Link href="/me/fieldbook" className="mb-2 inline-flex min-h-12 items-center gap-1 font-semibold underline underline-offset-4">
      <ArrowLeft className="size-5" aria-hidden="true" />Fieldbook
    </Link>
  );
}

/** The single sentence under the card: the most recent record that the card's look is built from. */
function whyLine(history: HistoryEntry[], name: string): string | null {
  const latest = history.filter((h) => h.counted).sort((a, b) => b.at.localeCompare(a.at))[0];
  return latest ? historyLine(latest, name).text : null;
}

export default async function FieldbookCardPage({ params, searchParams }: { params: Promise<{ catId: string }>; searchParams: Promise<{ from?: string }> }) {
  const viewer = await requireMember();
  if (viewer.isGuest || !features().fieldbook) redirect("/me/fieldbook"); // the sample lives there; guests hold no cards
  const { catId } = await params;
  if (!UUID.test(catId)) notFound();
  const fresh = (await searchParams).from === "stamp";

  const data = await withUser(await sessionToken(), async (tx) => {
    const state = await fieldbookState(tx);
    if (!state.active) return { state, card: null, history: [], open: [] };
    const card = await getCard(tx, catId);
    if (!card) return { state, card: null, history: [], open: [] };
    return { state, card, history: await cardHistory(tx, card.catId), open: await catTasks(tx, card.catId) };
  });
  if (!data.state.active) redirect("/me/fieldbook");
  const { card, history, open } = data;
  if (!card) notFound();
  // A merged profile's card lives on the profile it was merged into.
  if (card.catId !== catId) redirect(`/me/fieldbook/${card.catId}`);

  const quiet = !celebrates(card);
  const story = storyFor(card);
  const why = whyLine(history, card.name);

  return (
    <>
      <Back />
      <OfflineNote />
      {card.stage === "browse" ? (
        <section data-testid="fieldbook-nocard" data-pending={card.pending}>
          <h1 className="font-display text-[1.75rem] font-bold leading-tight [overflow-wrap:anywhere]">No card for {card.name} yet</h1>
          {card.pending > 0
            ? <p className="mt-2" data-testid="fieldbook-pending">Your answer is waiting for a neighbour to review it. Nothing changes here until someone other than you has confirmed it.</p>
            : <p className="mt-2">A card starts when you save a sighting of {card.name} you made yourself, or when a neighbour confirms help you gave with a request about {card.name}.</p>}
        </section>
      ) : (
        <>
          <h1 className="sr-only">{card.name}&apos;s card</h1>
          <FieldbookCard reveal={fresh && !quiet}
            card={{ name: card.name, stage: card.stage, base: card.base, metOn: card.metOn, fact: card.fact, portraitPhotoId: card.portraitPhotoId, portraitFocus: card.portraitFocus }} />
          <section aria-labelledby="why-title" className="mt-5">
            <h2 id="why-title" className="font-display text-xl font-semibold">{chapterName(card.stage, card.base)}</h2>
            {why ? <p className="mt-1" data-testid="fieldbook-why">{why}</p> : null}
            {card.base === "introduced" ? <p className="mt-1 text-muted">This card began with help from a distance, so it says Introduced. It will say Met once you save a sighting of your own.</p> : null}
            {card.stage === "helping" ? (
              <p className="mt-1 text-muted">
                Confirmed help on {card.contributions} {card.contributions === 1 ? "day" : "different days"} so far. The drawing is finished after {FRIEND_DAYS} different days, whenever that happens to be.
              </p>
            ) : null}
            {card.pending > 0 ? <p className="mt-1" data-testid="fieldbook-pending">One answer is waiting for a neighbour to review it.</p> : null}
            {card.catState === "merged" ? <p className="mt-1 text-muted">This profile was merged into another one.</p> : null}
          </section>
          {card.stage === "friend" ? (
            <section aria-labelledby="story-title" className="mt-6 border-t border-hairline pt-5" data-testid="fieldbook-story" data-approved-bio={story.approvedBio}>
              <h2 id="story-title" className="font-display text-xl font-semibold">{story.approvedBio ? `${card.name}'s story` : `What the profile says`}</h2>
              <p className="mt-1 whitespace-pre-line [overflow-wrap:anywhere]">{story.text}</p>
              {story.approvedBio ? <p className="mt-1 text-sm text-muted">Written from the profile and approved by a neighbour.</p> : <p className="mt-1 text-sm text-muted">No story has been approved for {card.name} yet, so this is only what is recorded.</p>}
            </section>
          ) : null}
        </>
      )}

      {open.length ? (
        <section aria-labelledby="open-title" className="mt-6 border-t border-hairline pt-5">
          <h2 id="open-title" className="font-display text-xl font-semibold">Requests about {card.name}</h2>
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
      ) : null}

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
        {card.met ? <RemoveStampButton catId={card.catId} name={card.name} /> : null}
      </div>
    </>
  );
}
