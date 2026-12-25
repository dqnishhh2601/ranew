"use client";
// A guest's two ways out, each behind a second step so neither is a slip of the thumb: start the walkthrough again
// (deletes this guest's cards, tasks, story days and practice sightings), or leave the demo altogether.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, RotateCcw } from "lucide-react";
import { signOutAction } from "@/app/actions/auth";
import { guestResetAction } from "@/app/actions/guestGame";
import { Button, Notice } from "@/components/ui";

export function GuestControls({ cards }: { cards: number }) {
  const router = useRouter();
  const [open, setOpen] = useState<"reset" | "leave" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function reset() {
    setBusy(true); setError(null);
    const r = await guestResetAction();
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    setOpen(null); setDone(true);
    router.refresh();
  }

  return (
    <div className="space-y-3" id="guest-reset" data-testid="guest-controls">
      {done ? <Notice tone="success">Started again. Your demo is empty: no cards, no tasks, story day 1.</Notice> : null}
      {error ? <Notice tone="warning">{error}</Notice> : null}
      {open === "reset" ? (
        <div className="rounded-2xl border border-line p-3" data-testid="reset-confirm">
          <p className="font-semibold">Start the walkthrough again?</p>
          <p className="mt-1 text-muted">This deletes {cards === 1 ? "your card" : cards ? `your ${cards} cards` : "your progress"}, the tasks you finished, your story days and your practice sightings. It cannot be undone. Nobody else is affected.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" tone="secondary" disabled={busy} onClick={() => void reset()} data-testid="reset-yes">{busy ? "Deleting…" : "Delete and start again"}</Button>
            <Button type="button" tone="secondary" disabled={busy} onClick={() => setOpen(null)}>Keep everything</Button>
          </div>
        </div>
      ) : open === "leave" ? (
        <div className="rounded-2xl border border-line p-3" data-testid="leave-confirm">
          <p className="font-semibold">Leave the demo?</p>
          <p className="mt-1 text-muted">This ends your guest session on this device. Your cards cannot be opened again afterwards, and the demo data is deleted within seven days.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <form action={signOutAction}><Button type="submit" tone="secondary" data-testid="leave-yes"><LogOut className="size-5" aria-hidden="true" />Leave the demo</Button></form>
            <Button type="button" tone="secondary" onClick={() => setOpen(null)}>Stay</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" tone="secondary" onClick={() => { setDone(false); setOpen("reset"); }} data-testid="guest-reset"><RotateCcw className="size-5" aria-hidden="true" />Start again</Button>
          <Button type="button" tone="secondary" onClick={() => setOpen("leave")} data-testid="guest-leave"><LogOut className="size-5" aria-hidden="true" />Leave the demo</Button>
        </div>
      )}
    </div>
  );
}
