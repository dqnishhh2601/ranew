"use client";
// Small client pieces shared by the request and Fieldbook screens. Every action keeps what was typed on
// failure, says plainly what happened, and refreshes the page data afterwards (so a conflict shows who got there first).
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { WifiOff } from "lucide-react";
import { Button, Notice, Textarea } from "@/components/ui";
import type { ActionResult } from "@/lib/errors";
import { unsafeTextReason, UNSAFE_HELP } from "@/lib/safety";

export const OFFLINE_TEXT = "You're offline. Nothing was lost: what you typed is still here, and you can send it again when you're back.";

export function useRun() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run<T>(fn: () => Promise<ActionResult<T>>, after?: (data: T) => void): Promise<boolean> {
    setBusy(true);
    setError(null);
    let ok = false;
    try {
      const r = await fn();
      if (r.ok) {
        ok = true;
        after?.(r.data);
      } else {
        setError(r.message);
      }
      router.refresh();
    } catch {
      setError(typeof navigator !== "undefined" && navigator.onLine === false ? OFFLINE_TEXT : "We couldn't reach Ranew. Nothing was lost. Try again.");
    }
    setBusy(false);
    return ok;
  }
  return { busy, error, run, setError };
}

const subscribe = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

/** Says so when the device is offline, so an old card is not mistaken for the current one. */
export function OfflineNote({ children }: { children?: ReactNode }) {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <p role="status" data-testid="offline-note" className="mb-3 flex items-start gap-2 rounded-xl border border-line bg-paper p-3 text-ink">
      <WifiOff className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <span>{children ?? "You're offline. This is what was loaded last; it will catch up when you're back online."}</span>
    </p>
  );
}

/**
 * A button that opens a short "why" box before doing something that needs a reason
 * (send back, reopen, withdraw, close, invalidate, switch off). The reason is checked for unsafe text as it is typed.
 */
export function ReasonAction({ id, label, prompt, confirm, hint, tone = "secondary", action, testId }: {
  id: string; label: string; prompt: string; confirm: string; hint?: string; tone?: "primary" | "secondary" | "danger";
  action: (reason: string) => Promise<ActionResult<unknown>>; testId?: string;
}) {
  const { busy, error, run } = useRun();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const unsafe = unsafeTextReason(text);
  if (!open) {
    return <Button type="button" tone={tone === "danger" ? "secondary" : tone} onClick={() => setOpen(true)} data-testid={testId}>{label}</Button>;
  }
  return (
    <form className="w-full space-y-2 rounded-xl border border-line bg-paper p-3"
      onSubmit={(e) => { e.preventDefault(); void run(() => action(text), () => { setOpen(false); setText(""); }); }}>
      <label htmlFor={id} className="block font-semibold text-ink">{prompt}</label>
      <Textarea id={id} value={text} onChange={(e) => setText(e.target.value)} maxLength={200} rows={2} autoFocus aria-describedby={hint ? `${id}-hint` : undefined} />
      {hint ? <p id={`${id}-hint`} className="text-sm text-muted">{hint}</p> : null}
      {unsafe ? <Notice tone="warning">{UNSAFE_HELP[unsafe]}</Notice> : null}
      {error ? <Notice tone="warning">{error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || text.trim().length < 3 || !!unsafe} data-testid={testId ? `${testId}-confirm` : undefined}>{busy ? "Saving…" : confirm}</Button>
        <Button type="button" tone="secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}
