import { redirect } from "next/navigation";
import { demoSignInAction } from "@/app/actions/auth";
import { SignInForm } from "@/components/AuthForms";
import { Card, Notice, PageTitle } from "@/components/ui";
import { DEMO_PERSONAS, demoEnabled } from "@/server/auth";
import { getViewer } from "@/web/session";

export const metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const viewer = await getViewer();
  if (viewer) redirect(viewer.membership ? "/" : "/join");
  const main = DEMO_PERSONAS.filter((p) => p.primary);
  const more = DEMO_PERSONAS.filter((p) => !p.primary);
  return (
    <>
      <PageTitle title="Welcome back" />
      <div className="space-y-4">
        {sp.expired ? <Notice tone="warning" title="Your session ended">Sign in again to carry on.</Notice> : null}
        {sp.signed_out ? <Notice tone="success">You&apos;re signed out. Nothing from your session is kept on this device.</Notice> : null}
        {sp.reset ? <Notice tone="success">Password updated. Sign in with the new one.</Notice> : null}
        <Card><SignInForm /></Card>
        {demoEnabled() ? (
          <Card className="bg-apricot-100/60">
            <h2 className="text-lg font-semibold">Try the demo</h2>
            <p className="mt-1 text-sm text-cocoa-700">
              Fictional neighbours and cats in an isolated demo neighbourhood. Each button signs you in as that person —
              open a second browser to see two neighbours at once.
            </p>
            <div className="mt-3 grid gap-2">
              {main.map((p) => (
                <form key={p.key} action={demoSignInAction}>
                  <input type="hidden" name="persona" value={p.key} />
                  <button type="submit" className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl bg-white px-4 text-left ring-1 ring-cream-300 hover:bg-cream-100">
                    <span><span className="block font-semibold">Continue as {p.name}</span><span className="block text-sm text-cocoa-700">{p.blurb}</span></span>
                    <span aria-hidden="true" className="text-ember-700">→</span>
                  </button>
                </form>
              ))}
            </div>
            <details className="mt-3">
              <summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold text-ember-700">More demo roles (for testing permissions)</summary>
              <div className="grid gap-2">
                {more.map((p) => (
                  <form key={p.key} action={demoSignInAction}>
                    <input type="hidden" name="persona" value={p.key} />
                    <button type="submit" className="flex min-h-12 w-full items-center justify-between rounded-2xl bg-white px-4 text-left text-sm ring-1 ring-cream-300 hover:bg-cream-100">
                      <span><span className="font-semibold">{p.name}</span> · {p.blurb}</span>
                    </button>
                  </form>
                ))}
              </div>
            </details>
          </Card>
        ) : null}
      </div>
    </>
  );
}
