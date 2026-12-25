"use client";
import { useState } from "react";
import { EyeOff, Eye } from "lucide-react";
import { invalidateStampAction, removeStampAction, restoreStampAction, setFieldbookEnabledAction, setFieldbookHiddenAction } from "@/app/actions/fieldbook";
import { Button, Notice } from "@/components/ui";
import { ReasonAction, useRun } from "./forms";

/** A member hides or shows Fieldbook for themselves. Nothing about care changes either way. */
export function HideFieldbookButton({ hidden }: { hidden: boolean }) {
  const { busy, error, run } = useRun();
  return (
    <div className="space-y-2">
      {error ? <Notice tone="warning">{error}</Notice> : null}
      <Button type="button" tone={hidden ? "primary" : "secondary"} disabled={busy} onClick={() => void run(() => setFieldbookHiddenAction(!hidden))} data-testid="fieldbook-hide">
        {hidden ? <Eye className="size-5" aria-hidden="true" /> : <EyeOff className="size-5" aria-hidden="true" />}
        {busy ? "Saving…" : hidden ? "Turn the collection back on" : "Switch to care-only mode"}
      </Button>
    </div>
  );
}

/** Moderators: the neighbourhood's switch. Reversible; no record is lost while it is off. */
export function NeighbourhoodSwitch({ enabled }: { enabled: boolean }) {
  return enabled
    ? <ReasonAction id="fieldbook-off" label="Switch Fieldbook off for everyone" prompt="Why is Fieldbook being switched off?" confirm="Switch off"
        hint="Cards and the weekly count stop showing. Care logs, requests and reports carry on exactly as before, and switching back on restores every card."
        action={(reason) => setFieldbookEnabledAction(false, reason)} testId="fieldbook-off" />
    : <ReasonAction id="fieldbook-on" label="Switch Fieldbook on" prompt="Why is Fieldbook being switched on?" confirm="Switch on" tone="primary"
        action={(reason) => setFieldbookEnabledAction(true, reason)} testId="fieldbook-on" />;
}

/** "That wasn't me": take your own stamp off a card. Two steps, so it is never a slip of the thumb. */
export function RemoveStampButton({ catId, name }: { catId: string; name: string }) {
  const { busy, error, run } = useRun();
  const [open, setOpen] = useState(false);
  if (!open) {
    return <Button type="button" tone="secondary" onClick={() => setOpen(true)} data-testid="stamp-remove">That wasn&apos;t {name}</Button>;
  }
  return (
    <div className="space-y-2 rounded-xl border border-line bg-paper p-3">
      <p className="text-ink">Take your stamp off this card? Your care log stays as it is. If the sighting itself was a mistake, remove that log from {name}&apos;s history too.</p>
      {error ? <Notice tone="warning">{error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={() => void run(() => removeStampAction(catId), () => setOpen(false))} data-testid="stamp-remove-confirm">{busy ? "Saving…" : "Remove my stamp"}</Button>
        <Button type="button" tone="secondary" disabled={busy} onClick={() => setOpen(false)}>Keep it</Button>
      </div>
    </div>
  );
}

/** Moderators: throw out a stamp that could not have been a real sighting, or put one back. */
export function StampReviewActions({ stampId, status }: { stampId: string; status: string }) {
  if (status === "invalidated") {
    return <ReasonAction id={`restore-${stampId}`} label="Restore" prompt="Why is this stamp being restored?" confirm="Restore stamp"
      action={(reason) => restoreStampAction(stampId, reason)} testId="stamp-restore" />;
  }
  return <ReasonAction id={`invalidate-${stampId}`} label="Remove stamp" prompt="Why is this stamp being removed?" confirm="Remove stamp"
    hint="The member sees that a moderator removed it, and your reason. Their care log is not changed."
    action={(reason) => invalidateStampAction(stampId, reason)} testId="stamp-invalidate" />;
}
