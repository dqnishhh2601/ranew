import Link from "next/link";
import { IdentifyExamples } from "@/components/IdentifyExamples";
import { IdentifyFlow } from "@/components/IdentifyFlow";
import { PageTitle, inputClass } from "@/components/ui";
import { requireMember } from "@/web/session";

export const metadata = { title: "Identify a cat" };

export default async function IdentifyPage() {
  const viewer = await requireMember();
  return (
    <>
      <PageTitle title="Identify a cat">Find a cat by name or markings, or try matching a photo.</PageTitle>
      <form action="/cats" method="get" role="search" className="mb-6 flex gap-2" data-testid="identify-search">
        <label htmlFor="identify-q" className="sr-only">Find a cat by name or markings</label>
        <input id="identify-q" name="q" type="search" autoComplete="off" placeholder="Name or markings, e.g. white socks" className={inputClass} />
        <button type="submit" className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-xl bg-ink px-5 font-semibold text-white">Find</button>
      </form>
      <h2 className="font-display text-xl font-semibold text-ink">Match a photo <span className="ml-1 inline-block rounded-full border border-line px-2.5 py-0.5 align-middle font-sans text-sm font-semibold text-cocoa-700" data-testid="identify-experimental">Experimental</span></h2>
      <p className="mb-4 mt-1 text-cocoa-700">
        Tested on cats it had never seen, it offered a match for about 1 in 4 photos of known cats, and wrongly offered one for about 1 in 10 new cats. Treat a suggestion as a place to start comparing markings.
      </p>
      {viewer.isGuest ? <IdentifyExamples /> : <IdentifyFlow />}
      <p className="mt-6 text-muted">
        Your photo is compared with this neighbourhood&apos;s reference photos on Ranew&apos;s own server. You choose the match; nothing is saved or linked until you do.{" "}
        <Link href="/me#how" className="font-semibold text-terracotta underline underline-offset-4">How Ranew helps</Link>
      </p>
    </>
  );
}
