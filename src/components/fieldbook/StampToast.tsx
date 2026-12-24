"use client";
import { useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { cx } from "@/components/ui";
import { FieldbookStyles, StampMark } from "./art";

/**
 * Shown after a care save succeeded and the database recorded a first sighting. It never blocks anything:
 * it sits in the page flow (or wherever the caller places it), can be dismissed at once, and can be ignored.
 * The 360 ms stamp motion is CSS only and is skipped under prefers-reduced-motion; the finished state is
 * what is rendered, so nothing depends on the animation running.
 */
export function StampToast({ catId, name, className, onDismiss }: { catId: string; name: string; className?: string; onDismiss?: () => void }) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div role="status" aria-live="polite" data-testid="stamp-toast"
      className={cx("fb-toast fb-paper flex items-center gap-3 rounded-2xl border border-line py-2 pl-3 pr-1 text-ink shadow-float", className)}>
      <FieldbookStyles />
      <StampMark date="" className="fb-stamp w-16 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-display text-lg font-semibold leading-tight [overflow-wrap:anywhere]">You met {name}!</p>
        <Link href={`/me/fieldbook/${catId}?from=stamp`} className="inline-flex min-h-12 items-center font-semibold text-terracotta underline underline-offset-4">View card</Link>
      </div>
      <button type="button" aria-label="Dismiss" onClick={() => { setOpen(false); onDismiss?.(); }}
        className="flex size-12 shrink-0 items-center justify-center rounded-full text-ink hover:bg-apricot">
        <X className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Convenience for the usual case: whatever `newStampsForLogs` returned (normally nothing, sometimes one). */
export function StampToasts({ stamps, className }: { stamps: { catId: string; name: string }[]; className?: string }) {
  if (!stamps.length) return null;
  return (
    <div className={cx("space-y-2", className)}>
      {stamps.map((s) => <StampToast key={s.catId} catId={s.catId} name={s.name} />)}
    </div>
  );
}
