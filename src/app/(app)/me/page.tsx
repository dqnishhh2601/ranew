import Link from "next/link";
import { BadgeCheck, BookOpen, ChevronRight, ClipboardList, FileLock2, Gavel, LogOut, MessageSquareWarning, ShieldQuestion } from "lucide-react";
import { leaveGuestAction, signOutAction } from "@/app/actions/auth";
import { Button, Chip, Notice, PageTitle, SectionTitle } from "@/components/ui";
import { features, howRanewHelps } from "@/server/features";
import { requireMember } from "@/web/session";

export const metadata = { title: "Me" };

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
  return (
    <>
      <PageTitle eyebrow={`${m.neighbourhoodName}${m.isDemo ? " · Demo data" : ""}`} title={viewer.displayName}>
        {viewer.isGuest ? "Guest demo" : (
          <span className="mt-1 flex flex-wrap gap-1.5">
            <Chip className={m.verification === "verified" ? "bg-sage-100 text-ink" : "bg-cream-200 text-ink"}>
              {m.verification === "verified" ? <BadgeCheck className="size-4" aria-hidden="true" /> : <ShieldQuestion className="size-4" aria-hidden="true" />}
              {VERIFICATION_TEXT[m.verification]}
            </Chip>
            {m.role === "moderator" ? <Chip className="bg-dusk-100 text-ink"><Gavel className="size-4" aria-hidden="true" />Moderator</Chip> : null}
          </span>
        )}
      </PageTitle>
      {sp.denied ? <Notice tone="warning" className="mb-4" title="That area is for moderators">You don&apos;t have access to moderation in this neighbourhood.</Notice> : null}

      <ul className="divide-y divide-hairline border-y border-hairline">
        {features().fieldbook && !viewer.isGuest ? <Item href="/me/fieldbook" icon={<BookOpen className="size-5" aria-hidden="true" />} title="Fieldbook" text="Cards for the cats you've met and helped." /> : null}
        {!viewer.isGuest ? <Item href="/tasks" icon={<ClipboardList className="size-5" aria-hidden="true" />} title="Requests" text="Small jobs a moderator has asked neighbours to help with." /> : null}
        {viewer.isGuest ? (
          <Item href="/guest" icon={<ShieldQuestion className="size-5" aria-hidden="true" />} title="What the guest demo can do" text="Explore, try a practice log, and see where a caretaker login is needed." />
        ) : (
          <>
            <Item href="/report" icon={<MessageSquareWarning className="size-5" aria-hidden="true" />} title="Report a concern" text="Private. Goes only to this neighbourhood's moderators." />
            <Item href="/me/reports" icon={<FileLock2 className="size-5" aria-hidden="true" />} title="My reports" text="Reports you've sent and any updates from moderators." />
            <Item href="/me/verification" icon={<BadgeCheck className="size-5" aria-hidden="true" />} title="Caretaker verification" text="Verified caretakers can see cats' exact spots." />
            {m.role === "moderator" ? <Item href="/moderation" icon={<Gavel className="size-5" aria-hidden="true" />} title="Moderation" text="Private reports, verification requests, held photos and duplicate cats." /> : null}
          </>
        )}
      </ul>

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
          <p className="text-muted">You&apos;re looking around as a guest. This demo session and any practice logs end by themselves; nothing here becomes a real record.</p>
          <form action={leaveGuestAction} className="mt-3"><Button type="submit">Log in as caretaker</Button></form>
          <form action={signOutAction} className="mt-2"><Button tone="secondary" type="submit"><LogOut className="size-5" aria-hidden="true" />End guest session</Button></form>
        </>
      ) : (
        <>
          <p className="text-muted">Neighbours see your display name next to what you log. Your email is never shown to anyone.</p>
          <form action={signOutAction} className="mt-3">
            <Button tone="secondary" type="submit"><LogOut className="size-5" aria-hidden="true" />Log out</Button>
          </form>
        </>
      )}
    </>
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
