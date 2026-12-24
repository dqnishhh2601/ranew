"use client";
// Keeps an open session current: polls a tiny revision counter and re-renders when a neighbour
// changes shared data, when the tab regains focus, once a minute (relative times) and at local midnight.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { WifiOff } from "lucide-react";

const POLL_MS = 3000;

export function LiveRefresh({ initialRevision, initialDay }: { initialRevision: number; initialDay: string }) {
  const router = useRouter();
  const last = useRef({ revision: initialRevision, day: initialDay, tick: 0 });
  const [state, setState] = useState<"live" | "offline" | "signed_out">("live");

  useEffect(() => {
    last.current.tick = Date.now();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      if (document.visibilityState === "visible") {
        try {
          const res = await fetch("/api/revision", { cache: "no-store" });
          if (res.status === 401) {
            setState("signed_out");
            return; // stop polling: the session ended
          }
          if (!res.ok) throw new Error("bad status");
          const body = (await res.json()) as { revision: number; day: string };
          const changed = body.revision !== last.current.revision || body.day !== last.current.day;
          const minute = Date.now() - last.current.tick > 60_000;
          setState("live");
          if (changed || minute) {
            last.current = { revision: body.revision, day: body.day, tick: Date.now() };
            router.refresh();
          }
        } catch {
          setState("offline");
        }
      }
      if (!stopped) timer = setTimeout(check, POLL_MS);
    };
    timer = setTimeout(check, POLL_MS);
    const onFocus = () => {
      clearTimeout(timer);
      void check();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    };
  }, [router]);

  if (state === "live") return null;
  return (
    <div role="status" className="fixed inset-x-3 top-3 z-40 mx-auto flex max-w-md items-center gap-2 rounded-2xl bg-dusk-700 px-4 py-3 text-sm font-semibold text-white shadow-card">
      <WifiOff className="size-4 shrink-0" aria-hidden="true" />
      {state === "offline" ? (
        <span>You&apos;re offline. This screen may be out of date — it will refresh when you reconnect.</span>
      ) : (
        <span>Your session has ended. <Link href="/sign-in?expired=1" className="underline">Sign in again</Link></span>
      )}
    </div>
  );
}
