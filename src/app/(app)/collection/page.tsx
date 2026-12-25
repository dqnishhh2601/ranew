// Collection: the viewer's own album. The most recent card stands in front; the others are within a tap.
// It lists only cards that exist. There is no list of cats still to find, no total, no percentage and no comparison
// with anyone. The directory of every cat (with search and all care details) is a separate page, one tap away.
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { CollectCard } from "@/components/collect/CollectCard";
import { FictionTag, GameTitle, HowCardsGrow } from "@/components/collect/bits";
import { HideFieldbookButton } from "@/components/fieldbook/FieldbookControls";
import { OfflineNote } from "@/components/fieldbook/forms";
import { YishunTogether } from "@/components/fieldbook/YishunTogether";
import { PostcardArt } from "@/components/fieldbook/art";
import { LinkButton } from "@/components/ui";
import { chapterName, dateLabel } from "@/lib/fieldbook";
import { withUser } from "@/server/db";
import { albumOrder, loadAlbum } from "@/server/domain/collection";
import { catTasks, fieldbookState, postcards, yishunTogether } from "@/server/domain/fieldbook";
import { features } from "@/server/features";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Collection" };

function AllCats({ place }: { place: string }) {
  return (
    <section aria-labelledby="all-cats-title" className="mt-8 border-t border-hairline pt-5">
      <h2 id="all-cats-title" className="font-display text-xl font-semibold">All cats in {place}</h2>
      <p className="mt-1 text-muted">Every cat on record, met or not, with its care history.</p>
      <form action="/cats" method="get" role="search" className="mt-3 flex gap-2" data-testid="collection-search">
        <label htmlFor="cat-q" className="sr-only">Find a cat by name or markings</label>
        <input id="cat-q" name="q" type="search" placeholder="Name or markings" className="block min-h-12 w-full min-w-0 rounded-full border border-line bg-surface px-4 text-base text-ink placeholder:text-muted" />
        <button type="submit" className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-full bg-ivory px-5 font-semibold text-petrol-900"><Search className="size-5" aria-hidden="true" />Find</button>
      </form>
      <Link href="/cats" className="mt-1 inline-flex min-h-12 items-center gap-1 font-semibold underline underline-offset-4" data-testid="all-cats-link">
        Open the directory<ChevronRight className="size-5" aria-hidden="true" />
      </Link>
    </section>
  );
}

export default async function CollectionPage({ searchParams }: { searchParams: Promise<{ card?: string }> }) {
  const viewer = await requireMember();
  const place = viewer.membership.neighbourhoodName;
  const isMod = viewer.membership.role === "moderator";
  const pick = (await searchParams).card ?? null;

  const data = await withUser(await sessionToken(), async (tx) => {
    const album = await loadAlbum(tx, viewer.isGuest);
    const state = viewer.isGuest ? null : await fieldbookState(tx);
    const member = album.active && !viewer.isGuest;
    // a member's "Help" leads to real requests about the front card's cat, when there are any
    const order = albumOrder(album.cards.filter((c) => c.stage !== "browse"));
    const frontId = (order.find((c) => c.catId === pick) ?? order[0])?.catId ?? null;
    const requests = member && frontId ? (await catTasks(tx, frontId)).length : 0;
    return { album, state, requests, together: member ? await yishunTogether(tx) : null, past: member ? await postcards(tx, 6) : [] };
  });
  const { album, state } = data;

  if (!album.active) {
    const hidden = !!state?.enabled && state.hidden && features().fieldbook;
    return (
      <div data-petrol>
        <GameTitle title="Collection">
          {hidden ? "You've hidden the collection." : `The collection is switched off for ${place}.`}
        </GameTitle>
        <p className="mx-auto max-w-md text-center">
          {hidden
            ? "Nothing about caring for cats changed when you hid it, and nothing was deleted. Your cards are as you left them."
            : "Care logs, requests and reports work exactly as they always have. If it is switched back on, every card returns as it was."}
        </p>
        <div className="mt-5 flex flex-col items-center gap-3">
          {hidden ? <HideFieldbookButton hidden /> : null}
          <LinkButton href="/cats" tone="secondary">All cats in {place}</LinkButton>
          <LinkButton href="/tasks" tone="secondary">See requests</LinkButton>
          {isMod && features().fieldbook && !hidden ? <LinkButton href="/tasks/review#fieldbook-switch" tone="secondary">Collection settings</LinkButton> : null}
        </div>
      </div>
    );
  }

  const cards = albumOrder(album.cards.filter((c) => c.stage !== "browse"));
  const waiting = album.cards.filter((c) => c.stage === "browse" && c.pending > 0);
  const front = cards.find((c) => c.catId === pick) ?? cards[0] ?? null;
  const rest = cards.filter((c) => c !== front);
  const older = data.past.filter((p) => p.weekStart !== data.together?.weekStart);
  const view = (c: (typeof cards)[number]) => ({ id: c.catId, name: c.name, stage: c.stage as "met" | "helping" | "friend", base: c.base, metOn: c.metOn, portraitPhotoId: c.portraitPhotoId, portraitFocus: c.portraitFocus });

  return (
    <div data-petrol>
      <GameTitle title="Collection">
        {album.isGuest ? <FictionTag>Guest · fictional demo</FictionTag> : <>The cats you have met and helped in {place}. Only you see your cards.</>}
      </GameTitle>
      <OfflineNote />

      {/* the leaf sprays beside the front card may run into the page margin, never past the edge of the screen */}
      <section aria-labelledby="cards-title" className="-mx-4 overflow-x-clip px-4">
        <h2 id="cards-title" className="sr-only">Your cards</h2>
        {front ? (
          <div data-testid="fieldbook-album">
            {/* on a short phone the front card is smaller, so the way on from it stays on the screen */}
            <div className="relative mx-auto w-full max-w-[20.5rem] short:max-w-[11.5rem]">
              <LeafSpray className="-left-[4.5rem] top-6" />
              <LeafSpray className="-right-[4.5rem] top-24" flip />
              <Link href={`/collection/${front.catId}`} className="relative block rounded-[2rem]" data-testid="front-card">
                <CollectCard card={view(front)} />
              </Link>
              <p className="mt-3 text-center font-display text-lg font-semibold" data-testid="fieldbook-chapter">{chapterName(front.stage, front.base)}</p>
            </div>
            {rest.length ? (
              <ul className="mx-auto mt-4 grid max-w-md grid-cols-3 gap-3 sm:grid-cols-4" aria-label="Your other cards">
                {rest.map((c) => (
                  <li key={c.catId}>
                    <Link href={`/collection?card=${c.catId}`} scroll={false} className="block rounded-[1.25rem]" data-testid={`album-${c.name}`}>
                      <CollectCard card={view(c)} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mx-auto mt-5 max-w-[19rem]">
              {front.stage !== "friend" && album.isGuest
                ? <LinkButton href={`/collection/${front.catId}/help`} className="w-full" data-testid="help-cat">Help {front.name}</LinkButton>
                : front.stage !== "friend" && data.requests
                  ? <LinkButton href={`/collection/${front.catId}#help`} className="w-full" data-testid="help-cat">Help {front.name}</LinkButton>
                  : <LinkButton href={`/collection/${front.catId}`} className="w-full" data-testid="view-card">View {front.name}&apos;s card</LinkButton>}
              {!album.isGuest && front.stage !== "friend" && !data.requests ? <p className="mt-2 text-center text-sm text-muted">No request about {front.name} is open right now. <Link href="/tasks" className="font-semibold underline underline-offset-4">See all requests</Link></p> : null}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-md rounded-[1.5rem] border border-line bg-surface p-5 text-center" data-testid="fieldbook-empty">
            <p className="font-display text-xl font-semibold">No cards yet</p>
            {album.isGuest ? (
              <>
                <p className="mt-1">Your first card arrives when you choose which demo cat you have met and save a sighting. Everything here is fictional and private to this browser.</p>
                <div className="mt-4"><LinkButton href="/scan" className="w-full">Open Scan</LinkButton></div>
              </>
            ) : (
              <>
                <p className="mt-1">Your first card arrives when you save a sighting of a cat you saw yourself, or when a neighbour confirms help you gave with a request.</p>
                <p className="mt-2 text-muted">There is nothing to catch up on. Cards come from ordinary care, at your own pace.</p>
              </>
            )}
          </div>
        )}
        {waiting.length ? (
          <ul className="mx-auto mt-4 max-w-md divide-y divide-hairline border-y border-hairline" data-testid="fieldbook-waiting">
            {waiting.map((c) => (
              <li key={c.catId}>
                <Link href={`/collection/${c.catId}`} className="flex min-h-12 items-center justify-between gap-3 py-3">
                  <span><span className="block font-semibold">{c.name}</span><span className="block text-sm text-muted">Your answer is waiting for a neighbour to review it.</span></span>
                  <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <div className="mx-auto max-w-md">
        <AllCats place={place} />
        {!album.isGuest ? <YishunTogether data={data.together} place={place} className="mt-8 border-t border-hairline pt-6" /> : null}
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
        <HowCardsGrow guest={album.isGuest} />
        {album.isGuest ? (
          <section aria-labelledby="guest-title" className="mt-8">
            <h2 id="guest-title" className="font-display text-xl font-semibold">Your guest collection</h2>
            <p className="mt-1 text-muted">Kept for this browser for up to seven days, then deleted. Nothing here reaches a real neighbourhood.</p>
            <p className="mt-1"><Link href="/me#guest-reset" className="inline-flex min-h-12 items-center font-semibold underline underline-offset-4">Start again or leave the demo</Link></p>
          </section>
        ) : (
          <section aria-labelledby="settings-title" className="mt-8">
            <h2 id="settings-title" className="font-display text-xl font-semibold">Not for you?</h2>
            <p className="mb-3 text-muted">Hide the collection and nothing else changes: the same map, logs, requests and reports. You can bring it back at any time.</p>
            <HideFieldbookButton hidden={false} />
            {isMod ? <p className="mt-3"><Link href="/tasks/review#fieldbook-switch" className="inline-flex min-h-12 items-center font-semibold underline underline-offset-4">Neighbourhood collection settings</Link></p> : null}
          </section>
        )}
      </div>
    </div>
  );
}

/** A spray of leaves in the page margin beside the front card. Decoration only; it sits behind everything. */
function LeafSpray({ className, flip }: { className?: string; flip?: boolean }) {
  const tones = ["#2a7a55", "#35935f", "#1f6048", "#3aa066", "#2a7a55", "#35935f"];
  return (
    <svg viewBox="0 0 120 300" aria-hidden="true" focusable="false" className={`pointer-events-none absolute h-[19rem] w-[7.5rem] opacity-90 ${flip ? "-scale-x-100" : ""} ${className ?? ""}`}>
      <path d="M96 296 C70 230 62 150 84 20" fill="none" stroke="#35935f" strokeWidth="3" strokeLinecap="round" />
      {tones.map((t, i) => {
        const y = 250 - i * 42, side = i % 2 ? 1 : -1, x = 80 - i * 1.5;
        return <path key={i} d={`M${x} ${y} q${side * 34} ${-34} ${side * 62} ${-22} q${-side * 14} ${34} ${-side * 62} ${22} Z`} fill={t} />;
      })}
    </svg>
  );
}
