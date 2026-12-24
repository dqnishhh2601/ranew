import Link from "next/link";
import { BadgeCheck, ChevronRight, FileLock2, Gavel, LogOut, MessageSquareWarning, ShieldQuestion } from "lucide-react";
import { signOutAction } from "@/app/actions/auth";
import { Button, Card, Chip, Notice, PageTitle, SectionTitle } from "@/components/ui";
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
      <PageTitle eyebrow={m.neighbourhoodName} title={viewer.displayName}>
        <span className="mt-1 flex flex-wrap gap-1.5">
          <Chip className={m.verification === "verified" ? "bg-sage-100 text-sage-700" : "bg-cream-200 text-cocoa-700"}>
            {m.verification === "verified" ? <BadgeCheck className="size-4" aria-hidden="true" /> : <ShieldQuestion className="size-4" aria-hidden="true" />}
            {VERIFICATION_TEXT[m.verification]}
          </Chip>
          {m.role === "moderator" ? <Chip className="bg-dusk-100 text-dusk-700"><Gavel className="size-4" aria-hidden="true" />Moderator</Chip> : null}
        </span>
      </PageTitle>
      {sp.denied ? <Notice tone="warning" className="mb-4" title="That area is for moderators">You don&apos;t have access to moderation in this neighbourhood.</Notice> : null}

      <ul className="space-y-2">
        <Item href="/report" icon={<MessageSquareWarning className="size-5" aria-hidden="true" />} title="Report a concern" text="Private. Goes only to this neighbourhood's moderators." />
        <Item href="/me/reports" icon={<FileLock2 className="size-5" aria-hidden="true" />} title="My reports" text="Reports you've sent and any updates from moderators." />
        <Item href="/me/verification" icon={<BadgeCheck className="size-5" aria-hidden="true" />} title="Caretaker verification" text="Verified caretakers can see cats' exact spots." />
        {m.role === "moderator" ? <Item href="/moderation" icon={<Gavel className="size-5" aria-hidden="true" />} title="Moderation" text="Private reports, verification requests, held photos and duplicate cats." /> : null}
      </ul>

      <SectionTitle>How Ranew uses AI</SectionTitle>
      <Card>
        <ul className="list-disc space-y-2 pl-5 text-cocoa-700">
          <li><strong className="text-cocoa-900">It only suggests.</strong> Possible photo matches, the text of a voice note, a tidier sentence, a draft bio. Nothing is saved, linked or changed until a person confirms it.</li>
          <li><strong className="text-cocoa-900">It runs on Ranew&apos;s own server.</strong> Small open models do the matching, voice-to-text and writing help. Your photos, voice and words are not sent to another company.</li>
          <li><strong className="text-cocoa-900">It doesn&apos;t keep what it doesn&apos;t need.</strong> Voice recordings are never stored. A photo used to find a match stays private to you and is deleted unless you choose to share it.</li>
          <li><strong className="text-cocoa-900">It can be wrong.</strong> Similar-looking cats get confused and voice notes get misheard, so every suggestion is shown for you to check. When a model is slow or unavailable, Ranew says so and uses a plain version instead.</li>
          <li><strong className="text-cocoa-900">Statuses and smart-log drafts are not AI.</strong> &ldquo;Needs care&rdquo; and &ldquo;Not seen&rdquo; come from fixed rules over what neighbours logged &mdash; records, not diagnoses. Smart log turns your sentence into a draft with fixed rules too; a language model was tried there, made it worse, and was switched off.</li>
        </ul>
      </Card>

      <SectionTitle>Your account</SectionTitle>
      <Card>
        <p className="text-cocoa-700">Neighbours see your display name next to what you log. Your email is never shown to anyone.</p>
        <form action={signOutAction} className="mt-3">
          <Button tone="secondary" type="submit"><LogOut className="size-5" aria-hidden="true" />Sign out</Button>
        </form>
      </Card>
    </>
  );
}

function Item({ href, icon, title, text }: { href: string; icon: React.ReactNode; title: string; text: string }) {
  return (
    <li>
      <Link href={href} className="flex min-h-16 items-center gap-3 rounded-[var(--radius-card)] bg-white p-4 shadow-card ring-1 ring-cream-200 hover:bg-cream-100">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-apricot-100 text-ember-700">{icon}</span>
        <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span><span className="block text-sm text-cocoa-700">{text}</span></span>
        <ChevronRight className="size-5 shrink-0 text-cocoa-500" aria-hidden="true" />
      </Link>
    </li>
  );
}
