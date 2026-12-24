// The Fieldbook album: the member's own cards, the shared weekly list and its postcards.
// It lists only cards that exist. There is no list of cats still to find, no totals and no comparison with anyone.
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { FieldbookCard } from "@/components/fieldbook/FieldbookCard";
import { HideFieldbookButton } from "@/components/fieldbook/FieldbookControls";
import { OfflineNote } from "@/components/fieldbook/forms";
import { SampleReplay } from "@/components/fieldbook/SampleReplay";
import { YishunTogether } from "@/components/fieldbook/YishunTogether";
import { FieldbookStyles, PostcardArt } from "@/components/fieldbook/art";
import { LinkButton, PageTitle } from "@/components/ui";
import { CHAPTER, dateLabel } from "@/lib/fieldbook";
import { withUser } from "@/server/db";
import { fieldbookState, listCards, postcards, yishunTogether } from "@/server/domain/fieldbook";
import { features } from "@/server/features";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Fieldbook" };

const HOW: [string, string][] = [
  [CHAPTER.met, "Save a sighting of a cat you saw yourself. Seeing the same cat again changes nothing."],
  [CHAPTER.helping, "Do a request a moderator posted, and have a different neighbour confirm it."],
  [CHAPTER.friend, "Confirmed help on three different days. Feeding more, or more often, never moves a card."],
];

function HowCardsGrow() {
  return (
    <section aria-labelledby="how-title" className="mt-8">
      <h2 id="how-title" className="font-display text-xl font-semibold">How a card grows</h2>
      <dl className="mt-2 divide-y divide-hairline border-y border-hairline">
        {HOW.map(([name, text]) => (
          <div key={name} className="py-3">
            <dt className="font-semibold">{name}</dt>
            <dd className="text-muted">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default async function FieldbookPage() {
  const viewer = await requireMember();
  const place = viewer.membership.neighbourhoodName;

  // Guests never hold cards and nothing they do here is saved: a sample that lives only in the browser.
  if (viewer.isGuest) {
    return (
      <>
        <PageTitle title="Fieldbook">A keepsake of the cats a caretaker has met and helped. Guests don&apos;t keep cards.</PageTitle>
        <SampleReplay />
        <div className="mt-6"><LinkButton href="/guest?for=fieldbook" tone="secondary" className="w-full">About the guest demo</LinkButton></div>
      </>
    );
  }

  const data = await withUser(await sessionToken(), async (tx) => {
    const state = await fieldbookState(tx);
    // FIELDBOOK=0 switches it off for the whole installation, whatever a neighbourhood has chosen.
    if (!features().fieldbook) return { state: { ...state, enabled: false, active: false }, cards: [], together: null, past: [] };
    if (!state.active) return { state, cards: [], together: null, past: [] };
    return { state, cards: await listCards(tx), together: await yishunTogether(tx), past: await postcards(tx, 6) };
  });
  const { state } = data;
  const isMod = viewer.membership.role === "moderator";

  if (!state.enabled) {
    return (
      <>
        <PageTitle title="Fieldbook">Fieldbook is switched off for {place}.</PageTitle>
        <p>Care logs, requests and reports work exactly as they always have. If it is switched back on, every card returns as it was.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <LinkButton href="/tasks" tone="secondary">See requests</LinkButton>
          {isMod && features().fieldbook ? <LinkButton href="/tasks/review#fieldbook-switch" tone="secondary">Fieldbook settings</LinkButton> : null}
        </div>
      </>
    );
  }
  if (state.hidden) {
    return (
      <>
        <PageTitle title="Fieldbook">You&apos;ve hidden Fieldbook.</PageTitle>
        <p className="mb-4">Nothing about caring for cats changed when you hid it, and nothing was deleted. Your cards are as you left them.</p>
        <HideFieldbookButton hidden />
      </>
    );
  }

  const cards = data.cards.filter((c) => c.stage !== "browse");
  const waiting = data.cards.filter((c) => c.stage === "browse" && c.pending > 0);
  const older = data.past.filter((p) => p.weekStart !== data.together?.weekStart);
  return (
    <>
      <PageTitle title="Fieldbook">A keepsake of the cats you have met and helped in {place}. Only you see your cards.</PageTitle>
      <FieldbookStyles />
      <OfflineNote />

      <section aria-labelledby="cards-title">
        <h2 id="cards-title" className="sr-only">Your cards</h2>
        {cards.length ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="fieldbook-album">
            {cards.map((c) => (
              <li key={c.catId}>
                <Link href={`/me/fieldbook/${c.catId}`} className="block rounded-[1.25rem]" aria-label={`${c.name}'s card`}>
                  <FieldbookCard size="tile" card={{ name: c.name, stage: c.stage as "met" | "helping" | "friend", base: c.base, metOn: c.metOn, fact: c.fact, portraitPhotoId: c.portraitPhotoId, portraitFocus: c.portraitFocus }} />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="fb-paper rounded-[1.25rem] border border-line p-5" data-testid="fieldbook-empty">
            <p className="font-display text-xl font-semibold">No cards yet</p>
            <p className="mt-1">Your first card arrives when you save a sighting of a cat you saw yourself, or when a neighbour confirms help you gave with a request.</p>
            <p className="mt-2 text-muted">There is nothing to catch up on. Cards come from ordinary care, at your own pace.</p>
          </div>
        )}
        {waiting.length ? (
          <ul className="mt-4 divide-y divide-hairline border-y border-hairline" data-testid="fieldbook-waiting">
            {waiting.map((c) => (
              <li key={c.catId}>
                <Link href={`/me/fieldbook/${c.catId}`} className="flex min-h-12 items-center justify-between gap-3 py-3">
                  <span><span className="block font-semibold">{c.name}</span><span className="block text-sm text-muted">Your answer is waiting for a neighbour to review it.</span></span>
                  <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <YishunTogether data={data.together} place={place} className="mt-8 border-t border-hairline pt-6" />

      {older.length ? (
        <section aria-labelledby="postcards-title" className="mt-8">
          <h2 id="postcards-title" className="font-display text-xl font-semibold">Postcards</h2>
          <p className="text-muted">One for each week {place} finished its list. Everyone in the neighbourhood has the same ones.</p>
          <ul className="mt-3 grid grid-cols-2 gap-3">
            {older.map((p) => (
              <li key={p.weekStart}>
                <PostcardArt small place={place} label={`Postcard for the week of ${dateLabel(p.weekStart)}`} className="w-full rounded-xl" />
                <p className="mt-1 text-sm text-muted">Week of {dateLabel(p.weekStart)}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <HowCardsGrow />

      <section aria-labelledby="settings-title" className="mt-8">
        <h2 id="settings-title" className="font-display text-xl font-semibold">Not for you?</h2>
        <p className="mb-3 text-muted">Hide Fieldbook and nothing else changes: the same map, logs, requests and reports. You can bring it back at any time.</p>
        <HideFieldbookButton hidden={false} />
        {isMod ? <p className="mt-3"><Link href="/tasks/review#fieldbook-switch" className="inline-flex min-h-12 items-center font-semibold underline underline-offset-4">Neighbourhood Fieldbook settings</Link></p> : null}
      </section>
    </>
  );
}
