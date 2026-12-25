import { leaveGuestAction } from "@/app/actions/auth";
import { Button, LinkButton, PageTitle } from "@/components/ui";
import { requireMember } from "@/web/session";

export const metadata = { title: "Guest demo" };

const WHAT: Record<string, string> = {
  photo: "Adding photos",
  log: "The full care log",
  cat: "Adding or editing a cat",
  identify: "Identifying a cat from your own photo",
  moderation: "Moderation",
  fieldbook: "The Fieldbook",
  account: "Account settings",
};

/** Where a guest lands when something needs a real caretaker account. Says what the demo can and cannot do, plainly. */
export default async function GuestPage({ searchParams }: { searchParams: Promise<{ for?: string }> }) {
  const viewer = await requireMember();
  const what = WHAT[(await searchParams).for ?? ""] ?? null;
  return (
    <>
      <PageTitle title={what ? `${what} needs a caretaker login` : "You're looking around as a guest"}>
        The guest demo shows a made-up Yishun neighbourhood. None of these cats, people or records are real.
      </PageTitle>
      <h2 className="mt-2 text-lg font-semibold">As a guest you can</h2>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        <li>Explore the map, the cats and their care history</li>
        <li>Save a practice feed or sighting. Only you can see it, and it is deleted when the demo session ends</li>
        <li>Try Identify on prepared example photos</li>
        <li>Report a concern about a demo cat, in words. The demo&apos;s caretakers can take it, check, and tell you what they found</li>
      </ul>
      <h2 className="mt-5 text-lg font-semibold">Guests can&apos;t</h2>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        <li>Upload photos or evidence</li>
        <li>Attach a photo or an exact place to a report, or see anyone else&apos;s reports</li>
        <li>Change cats, moderate, or see where a cat sleeps or is fed</li>
      </ul>
      <div className="mt-6 space-y-3">
        <LinkButton href="/" className="w-full">Back to the map</LinkButton>
        {viewer.isGuest ? (
          <form action={leaveGuestAction}><Button type="submit" tone="secondary" className="w-full">Log in as caretaker</Button></form>
        ) : null}
      </div>
    </>
  );
}
