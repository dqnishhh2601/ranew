import { notFound } from "next/navigation";
import { demoSignInAction } from "@/app/actions/auth";
import { PageTitle } from "@/components/ui";
import { DEMO_PERSONAS, personaLoginEnabled } from "@/server/auth";

export const metadata = { title: "Test accounts" };
export const dynamic = "force-dynamic";

/** One-tap sign-in as a fictional persona. Linked from the welcome screen only when DEMO_PERSONA_LOGIN=1; 404 otherwise. */
export default function DemoAccountsPage() {
  if (!personaLoginEnabled()) notFound();
  return (
    <>
      <PageTitle title="Test accounts">Fictional people in the Yishun demo data. For team testing only.</PageTitle>
      <ul className="divide-y divide-hairline border-y border-hairline">
        {DEMO_PERSONAS.map((p) => (
          <li key={p.key}>
            <form action={demoSignInAction}>
              <input type="hidden" name="persona" value={p.key} />
              <button type="submit" className="flex min-h-14 w-full items-center justify-between gap-3 px-1 text-left hover:bg-cream-100">
                <span><span className="block font-semibold">Continue as {p.name}</span><span className="block text-sm text-muted">{p.blurb}</span></span>
              </button>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}
