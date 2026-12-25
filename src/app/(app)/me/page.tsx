import Link from "next/link";
import { BadgeCheck, BookOpen, ChevronRight, ClipboardList, FileLock2, Gavel, LogOut, MessageSquareWarning, ShieldQuestion } from "lucide-react";
import { leaveGuestAction, signOutAction } from "@/app/actions/auth";
import { GuestControls } from "@/components/collect/GuestControls";
import { HideFieldbookButton } from "@/components/fieldbook/FieldbookControls";
import { storyDayLabel } from "@/lib/guestGame";
import { withUser } from "@/server/db";
import { loadAlbum } from "@/server/domain/collection";
import { fieldbookState } from "@/server/domain/fieldbook";
import { guestStory } from "@/server/domain/guestGame";
import { Button, Chip, Notice, SectionTitle } from "@/components/ui";
import { GameTitle } from "@/components/collect/bits";
import { features, howRanewHelps } from "@/server/features";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Profile" };

const VERIFICATION_TEXT = {
  unverified: "Not verified",
  pending: "Verification requested",
  verified: "Verified caretaker",
  rejected: "Verification not approved",
  revoked: "Verification withdrawn",
} as const;

export default async function MePage({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const viewer = await requireMember();
  const m = viewer.membership;
  const sp = await searchParams;
  const game = await withUser(await sessionToken(), async (tx) => {
    const album = await loadAlbum(tx, viewer.isGuest);
    const earned = album.cards.filter((c) => c.stage !== "browse").length;
    if (viewer.isGuest) return { on: album.active, earned, hidden: false, switchedOff: !album.active, story: album.active ? await guestStory(tx) : null };
    const state = features().fieldbook ? await fieldbookState(tx) : null;
    return { on: album.active, earned, hidden: !!state?.hidden, switchedOff: !state?.enabled, story: null };
  });
  const until = game.story?.expiresAt ? new Intl.DateTimeFormat("en-SG", { dateStyle: "medium", timeStyle: "short", timeZone: m.timeZone }).format(new Date(game.story.expiresAt)) : null;
  return (
    <div data-petrol>
      <GameTitle title="Profile" />
      <div className="mx-auto max-w-md">
      <section aria-label="You" className="mb-5 flex items-center gap-3.5 rounded-[1.5rem] bg-ivory p-4 text-petrol-900" data-testid="profile-identity">
        <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-full bg-petrol-900 font-display text-2xl font-bold text-ivory">{viewer.displayName.trim().charAt(0).toUpperCase() || "R"}</span>
        <div className="min-w-0">
          <p className="font-display text-2xl font-bold leading-tight [overflow-wrap:anywhere]" data-testid="profile-name">{viewer.displayName}</p>
          <p className="text-sm font-semibold text-[#2e4642]">{m.neighbourhoodName}{m.isDemo ? " · Demo data" : ""}</p>
          {viewer.isGuest ? <p className="mt-1 text-sm font-semibold text-[#2e4642]">Guest · fictional demo</p> : (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              <Chip className="bg-petrol-900 text-ivory">
                {m.verification === "verified" ? <BadgeCheck className="size-4" aria-hidden="true" /> : <ShieldQuestion className="size-4" aria-hidden="true" />}
                {VERIFICATION_TEXT[m.verification]}
              </Chip>
              {m.role === "moderator" ? <Chip className="bg-petrol-900 text-ivory"><Gavel className="size-4" aria-hidden="true" />Moderator</Chip> : null}
            </span>
          )}
        </div>
      </section>
      {sp.denied ? <Notice tone="warning" className="mb-4" title="That area is for moderators">You don&apos;t have access to moderation in this neighbourhood.</Notice> : null}

      <ul className="divide-y divide-hairline border-y border-hairline">
        {game.on ? <Item href="/collection" icon={<BookOpen className="size-5" aria-hidden="true" />} title="Collection" text={viewer.isGuest ? "Your private demo cards." : "Cards for the cats you've met and helped."} /> : null}
        {!viewer.isGuest ? <Item href="/tasks" icon={<ClipboardList className="size-5" aria-hidden="true" />} title="Requests" text="Small jobs a moderator has asked neighbours to help with." /> : null}
        {viewer.isGuest ? (
          <>
            <Item href="/report" icon={<MessageSquareWarning className="size-5" aria-hidden="true" />} title="Report a concern" text="Tell the caretakers here what you saw. No account needed." />
            <Item href="/me/reports" icon={<FileLock2 className="size-5" aria-hidden="true" />} title="My reports" text="Reports you've sent from this browser and what the caretakers told you." />
            <Item href="/guest" icon={<ShieldQuestion className="size-5" aria-hidden="true" />} title="What the guest demo can do" text="Explore, collect, report a concern, and see where a caretaker login is needed." />
          </>
        ) : (
          <>
            <Item href="/report" icon={<MessageSquareWarning className="size-5" aria-hidden="true" />} title="Report a concern" text="Private. Goes only to this neighbourhood's moderators." />
            <Item href="/me/reports" icon={<FileLock2 className="size-5" aria-hidden="true" />} title="My reports" text="Reports you've sent and any updates from moderators." />
            {m.verification === "verified" || m.role === "moderator" ? <Item href="/reports" icon={<MessageSquareWarning className="size-5" aria-hidden="true" />} title="Neighbours' reports" text="What visitors without an account have reported. Take one and go and check." /> : null}
            <Item href="/me/verification" icon={<BadgeCheck className="size-5" aria-hidden="true" />} title="Caretaker verification" text="Verified caretakers can see cats' exact spots." />
            {m.role === "moderator" ? <Item href="/moderation" icon={<Gavel className="size-5" aria-hidden="true" />} title="Moderation" text="Private reports, verification requests, held photos and duplicate cats." /> : null}
          </>
        )}
      </ul>

      <SectionTitle id="game">{viewer.isGuest ? "Your guest demo" : "Collection game"}</SectionTitle>
      {viewer.isGuest ? (
        <div data-testid="profile-guest">
          <p className="text-ink">
            <strong className="font-semibold">Everything here is fictional.</strong> The cats, neighbours, requests and reviews are made up, and nothing you do reaches a real neighbourhood. A report you send goes to the demo&apos;s caretakers, so you can see how reporting works.
          </p>
          <p className="mt-1 text-muted" data-testid="guest-kept">
            {game.story ? `${storyDayLabel(game.story.day)}. ${game.earned === 1 ? "1 card" : `${game.earned} cards`} so far. ` : ""}
            Kept for this browser{until ? ` until ${until}` : " for up to seven days"}, then deleted. No account, no email.
          </p>
          {game.on ? <div className="mt-3"><GuestControls cards={game.earned} /></div> : <p className="mt-2 text-muted">The collecting game is switched off on this server. The map and practice logs still work.</p>}
        </div>
      ) : game.switchedOff ? (
        <p className="text-muted" data-testid="profile-game-off">The collection is switched off for {m.neighbourhoodName}. Care logs, requests and reports work exactly as before.</p>
      ) : (
        <div data-testid="profile-game">
          <p className="text-muted">
            {game.hidden
              ? "Care-only mode is on: no cards, stamps or reveals anywhere. The map, logs, requests and reports are unchanged, and your cards are kept as you left them."
              : "Cards are a private keepsake of ordinary care. If you would rather not see them, care-only mode hides every card, stamp and reveal and changes nothing else."}
          </p>
          <div className="mt-3"><HideFieldbookButton hidden={game.hidden} /></div>
        </div>
      )}

      <SectionTitle id="how">How Ranew helps</SectionTitle>
      <dl className="divide-y divide-hairline border-b border-hairline" aria-labelledby="how" data-testid="how-ranew-helps">
        {howRanewHelps(features()).map((h) => (
          <div key={h.title} className="py-3">
            <dt className="font-semibold text-ink">{h.title}</dt>
            <dd className="text-muted">{h.text}</dd>
          </div>
        ))}
      </dl>

      <SectionTitle>Your account</SectionTitle>
      {viewer.isGuest ? (
        <>
          <p className="text-muted">You&apos;re playing as a guest. To log real care for real cats you need a caretaker account in a neighbourhood. Demo cards and practice logs never move into one.</p>
          <form action={leaveGuestAction} className="mt-3"><Button type="submit" tone="secondary">Log in as caretaker</Button></form>
        </>
      ) : (
        <>
          <p className="text-muted">Neighbours see your display name next to what you log. Your email is never shown to anyone.</p>
          <form action={signOutAction} className="mt-3">
            <Button tone="secondary" type="submit"><LogOut className="size-5" aria-hidden="true" />Log out</Button>
          </form>
        </>
      )}
      </div>
    </div>
  );
}

function Item({ href, icon, title, text }: { href: string; icon: React.ReactNode; title: string; text: string }) {
  return (
    <li>
      <Link href={href} className="flex min-h-16 items-center gap-3 py-3 hover:bg-cream-100">
        <span className="flex size-10 shrink-0 items-center justify-center text-ink">{icon}</span>
        <span className="min-w-0 flex-1"><span className="block font-semibold text-ink">{title}</span><span className="block text-sm text-muted">{text}</span></span>
        <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />
      </Link>
    </li>
  );
}
