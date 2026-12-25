"use client";
// A verified caretaker answers a guest's report: take it, go and look, then say what they found. Each step tells
// the guest something in a fixed sentence written by the database; nothing a caretaker types reaches the guest here.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { checkReportAction } from "@/app/actions/reports";
import { CHECK_OUTCOMES, type CheckOutcome, type ReportCheck as Check } from "@/lib/types";
import { Button, Notice, cx } from "./ui";

const OUTCOME_BUTTON: Record<CheckOutcome, string> = { seen_ok: "No problem found", needs_care: "Care is needed", not_found: "Couldn't find the cat" };
const OUTCOME_TELLS: Record<CheckOutcome, string> = {
  seen_ok: "The guest is told a caretaker checked and did not find a problem.",
  needs_care: "The guest is told a caretaker agrees and that caretakers are following up. Open a follow-up on the cat so others can see it.",
  not_found: "The guest is told a caretaker looked and could not find the cat.",
};

export function ReportCheck({ id, check, closed, canRelease }: { id: string; check: Check; closed: boolean; canRelease: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<CheckOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  const act = async (action: "take" | "release" | "done") => {
    setBusy(true);
    setError(null);
    try {
      const r = await checkReportAction({ id, action, outcome: action === "done" ? outcome : null });
      if (r.ok) {
        setOutcome(null);
        router.refresh();
      } else {
        setError(r.code === "conflict" ? `${r.message} The list below is up to date.` : r.message);
        if (r.code === "conflict") router.refresh();
      }
    } catch {
      setError("We couldn't reach Ranew. Nothing changed. Try again.");
    }
    setBusy(false);
  };

  if (closed || check.state === "done") return null;
  const mine = check.state === "taken" && check.byMe;
  const others = check.state === "taken" && !check.byMe;

  return (
    <div className="mt-3 space-y-3" data-testid="report-check" data-state={check.state}>
      {check.state === "open" ? (
        <Button type="button" onClick={() => void act("take")} disabled={busy} className="w-full" data-testid="check-take">{busy ? "Taking…" : "I'll check"}</Button>
      ) : null}
      {mine ? (
        <fieldset>
          <legend className="mb-2 font-semibold">What did you find?</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {CHECK_OUTCOMES.map((o) => (
              <button key={o} type="button" aria-pressed={outcome === o} onClick={() => setOutcome(o)} data-testid={`check-${o}`}
                className={cx("min-h-12 rounded-2xl px-3 text-left font-semibold ring-1 ring-inset", outcome === o ? "bg-cocoa-900 text-cream-50 ring-cocoa-900" : "bg-surface ring-cream-300")}>{OUTCOME_BUTTON[o]}</button>
            ))}
          </div>
          {outcome ? <p className="mt-2 text-sm text-cocoa-700" data-testid="check-tells">{OUTCOME_TELLS[outcome]}</p> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" onClick={() => void act("done")} disabled={busy || !outcome} className="flex-1" data-testid="check-done">{busy ? "Saving…" : "Record what I found"}</Button>
            <Button type="button" tone="secondary" onClick={() => void act("release")} disabled={busy} data-testid="check-release">I can&apos;t go</Button>
          </div>
        </fieldset>
      ) : null}
      {others && canRelease ? (
        <Button type="button" tone="secondary" onClick={() => void act("release")} disabled={busy} data-testid="check-release">Make it available again</Button>
      ) : null}
      {error ? <Notice tone="error" title="Not saved">{error}</Notice> : null}
    </div>
  );
}
