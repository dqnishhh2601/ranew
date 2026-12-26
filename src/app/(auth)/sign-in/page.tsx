import Link from "next/link";
import { redirect } from "next/navigation";
import { guestAction } from "@/app/actions/auth";
import { SignInForm } from "@/components/AuthForms";
import { LinkButton, Notice } from "@/components/ui";
import { demoEnabled, personaLoginEnabled } from "@/server/auth";
import { getViewer } from "@/web/session";

export const metadata = { title: "Welcome" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const viewer = await getViewer();
  if (viewer && !viewer.isGuest) redirect(viewer.membership ? "/" : "/join");
  // A session that ended may have been a guest's: that screen offers both ways back in, not only the caretaker form.
  const login = sp.login === "1" || !!sp.reset;
  return (
    <>
      {/* One real photograph, in the same arched gold frame as a collection card. Upright phones get a taller cut. */}
      <div className={login ? "mx-auto w-40" : "mx-auto flex min-h-44 w-full max-w-[19rem] flex-1 basis-44 portrait:max-h-[27rem]"}>
        <picture className="block size-full overflow-hidden bg-petrol-800 shadow-[0_0_0_3px_#e9b44c,0_0_0_7px_#0d2b2b,0_0_0_9px_#b8861f,0_18px_36px_rgb(0_0_0/0.4)]"
          style={{ borderRadius: "50% 50% 7% 7% / 37.5% 37.5% 5.25% 5.25%" }}>
          {login ? null : <source media="(orientation: portrait)" type="image/webp" srcSet="/entry/hero-tall-640.webp 640w, /entry/hero-tall-1080.webp 1080w" sizes="(min-width: 28rem) 19rem, 80vw" />}
          {login ? null : <source media="(orientation: portrait)" srcSet="/entry/hero-tall-640.jpg 640w, /entry/hero-tall-1080.jpg 1080w" sizes="(min-width: 28rem) 19rem, 80vw" />}
          <source type="image/webp" srcSet="/entry/hero-828.webp 828w, /entry/hero-1500.webp 1500w" sizes="(min-width: 28rem) 19rem, 80vw" />
          <img src="/entry/hero-828.jpg" srcSet="/entry/hero-828.jpg 828w, /entry/hero-1500.jpg 1500w" sizes="(min-width: 28rem) 19rem, 80vw"
            width={828} height={466} alt="A ginger cat resting on a corridor floor behind railings" fetchPriority="high"
            className={login ? "aspect-[4/5] w-full object-cover" : "size-full object-cover object-[50%_42%]"} />
        </picture>
      </div>
      <h1 className="mt-7 text-center font-display text-[2.75rem] font-bold leading-none text-ink">Welcome!</h1>
      <p className="mt-2 text-center text-lg text-muted">Meet the cats of Yishun.</p>

      <div className="mt-6 space-y-3">
        {sp.expired ? <Notice tone="warning" title="Your session ended">{demoEnabled() ? "Play as guest or log in to carry on." : "Log in again to carry on."}</Notice> : null}
        {sp.signed_out ? <Notice tone="success">You&apos;re logged out. Nothing from your session is kept on this device.</Notice> : null}
        {sp.reset ? <Notice tone="success">Password updated. Log in with the new one.</Notice> : null}
        {sp.guest === "unavailable" ? <Notice tone="warning">Guest access isn&apos;t available right now. Try again in a few minutes.</Notice> : null}

        {login ? (
          <section aria-labelledby="login-title">
            <h2 id="login-title" className="mb-3 text-xl font-semibold">Log in as caretaker</h2>
            <SignInForm />
            <p className="mt-4"><Link href="/sign-in" className="inline-flex min-h-12 items-center font-semibold text-terracotta underline underline-offset-4">Back</Link></p>
          </section>
        ) : (
          <>
            {demoEnabled() ? (
              <form action={guestAction}>
                <button type="submit" data-testid="play-as-guest"
                  className="flex min-h-14 w-full items-center justify-center rounded-full bg-tangerine px-5 text-[1.1875rem] font-bold text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)] hover:bg-tangerine-deep">
                  {viewer?.isGuest ? "Continue as guest" : "Play as guest"}
                </button>
                <p className="mt-2 text-center text-sm text-muted" data-testid="guest-fiction-note">No account needed. A fictional demo: made-up cats and neighbours, kept in this browser for up to seven days.</p>
              </form>
            ) : null}
            <LinkButton href="/sign-in?login=1" tone={demoEnabled() ? "secondary" : "primary"} className="w-full">Log in as caretaker</LinkButton>
            {/* Only where the one-tap test accounts are switched on (a demonstration): the way to the caretaker side. */}
            {personaLoginEnabled() ? (
              <p className="text-center text-sm">
                <Link href="/demo-accounts" data-testid="try-caretaker-demo" className="inline-flex min-h-12 items-center font-semibold text-terracotta underline underline-offset-4">Try the caretaker demo</Link>
              </p>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
