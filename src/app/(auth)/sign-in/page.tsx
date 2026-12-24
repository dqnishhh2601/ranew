import Link from "next/link";
import { redirect } from "next/navigation";
import { guestAction } from "@/app/actions/auth";
import { SignInForm } from "@/components/AuthForms";
import { LinkButton, Notice } from "@/components/ui";
import { demoEnabled } from "@/server/auth";
import { getViewer } from "@/web/session";

export const metadata = { title: "Welcome" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const viewer = await getViewer();
  if (viewer && !viewer.isGuest) redirect(viewer.membership ? "/" : "/join");
  const login = sp.login === "1" || !!sp.expired || !!sp.reset;
  return (
    <>
      {/* Upright phones get a taller cut of the same photo, so the picture fills the screen above the buttons. */}
      <picture className={login ? "block" : "block min-h-40 flex-1 basis-40 portrait:max-h-[30rem]"}>
        {login ? null : <source media="(orientation: portrait)" type="image/webp" srcSet="/entry/hero-tall-640.webp 640w, /entry/hero-tall-1080.webp 1080w" sizes="(min-width: 28rem) 26rem, 100vw" />}
        {login ? null : <source media="(orientation: portrait)" srcSet="/entry/hero-tall-640.jpg 640w, /entry/hero-tall-1080.jpg 1080w" sizes="(min-width: 28rem) 26rem, 100vw" />}
        <source type="image/webp" srcSet="/entry/hero-828.webp 828w, /entry/hero-1500.webp 1500w" sizes="(min-width: 28rem) 26rem, 100vw" />
        <img src="/entry/hero-828.jpg" srcSet="/entry/hero-828.jpg 828w, /entry/hero-1500.jpg 1500w" sizes="(min-width: 28rem) 26rem, 100vw"
          width={828} height={466} alt="A ginger cat resting on a corridor floor behind railings" fetchPriority="high"
          className={login ? "aspect-[16/9] w-full rounded-2xl bg-cream-200 object-cover" : "size-full rounded-2xl bg-cream-200 object-cover object-[50%_42%]"} />
      </picture>
      <h1 className="mt-6 text-[2.5rem] font-extrabold leading-none text-ink">Welcome!</h1>
      <p className="mt-2 text-lg text-muted">Meet the cats of Yishun.</p>

      <div className="mt-6 space-y-3">
        {sp.expired ? <Notice tone="warning" title="Your session ended">Log in again to carry on.</Notice> : null}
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
            <LinkButton href="/sign-in?login=1" className="w-full">Log in as caretaker</LinkButton>
            {demoEnabled() ? (
              <form action={guestAction}>
                <button type="submit" className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-line bg-paper px-5 text-base font-semibold text-ink hover:bg-cream-100">
                  Continue as guest
                  <span className="text-sm font-normal text-muted">Demo</span>
                </button>
              </form>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
