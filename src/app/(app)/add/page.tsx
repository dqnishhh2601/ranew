import Link from "next/link";
import { ChevronRight, Mic, PlusCircle, ScanSearch, SquarePen } from "lucide-react";
import { PageTitle } from "@/components/ui";
import { requireCaretaker } from "@/web/session";

export const metadata = { title: "Add" };

const OPTIONS = [
  { href: "/identify", icon: ScanSearch, title: "Identify a cat from a photo", text: "Take or choose a photo. Ranew suggests up to three possible matches — you decide." },
  { href: "/cats?pick=log", icon: SquarePen, title: "Log care", text: "Pick a cat and record a feed, water, grooming, a sighting or a vet visit." },
  { href: "/log", icon: Mic, title: "Smart log", text: "Say or type what you did, like “Fed Mochi half a can”. You review every field before saving." },
  { href: "/cats/new", icon: PlusCircle, title: "Add a new cat", text: "Create a profile by hand for a cat that isn't in the field guide yet." },
];

export default async function AddPage() {
  await requireCaretaker("identify");
  return (
    <>
      <PageTitle title="Add">What would you like to do?</PageTitle>
      <ul className="space-y-3">
        {OPTIONS.map(({ href, icon: Icon, title, text }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-20 items-center gap-4 rounded-[var(--radius-card)] bg-white p-4 shadow-card ring-1 ring-cream-200 hover:bg-cream-100">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-apricot-100 text-ember-700"><Icon className="size-6" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1"><span className="block text-lg font-semibold">{title}</span><span className="block text-cocoa-700">{text}</span></span>
              <ChevronRight className="size-5 shrink-0 text-cocoa-500" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
