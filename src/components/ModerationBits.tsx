"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { decideVerificationAction, revokeVerificationAction } from "@/app/actions/moderation";
import { moderatePhotoAction } from "@/app/actions/photos";
import { addReportNoteAction, addReportUpdateAction, transitionReportAction } from "@/app/actions/reports";
import { UNSAFE_HELP, unsafeTextReason } from "@/lib/safety";
import { REPORT_STATUS_LABEL, type ReportStatus } from "@/lib/types";
import { Button, Field, Input, Notice, Textarea, cx } from "./ui";

type Result = { ok: true } | { ok: false; message: string };

/** One reason box + buttons, shared by the small moderator decisions. */
function ReasonAction({ id, label, actions, minLength = 3 }: { id: string; label: string; actions: { label: string; tone?: "primary" | "secondary" | "danger"; run: (reason: string) => Promise<Result>; testId?: string }[]; minLength?: number }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async (run: (reason: string) => Promise<Result>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await run(reason.trim());
      if (r.ok) {
        setReason("");
        router.refresh();
      } else setError(r.message);
    } catch {
      setError("We couldn't reach Ranew. Nothing changed — try again.");
    }
    setBusy(false);
  };
  return (
    <div className="mt-2 space-y-2">
      <Field label={label} htmlFor={id}><Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={400} autoComplete="off" /></Field>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => <Button key={a.label} type="button" tone={a.tone ?? "primary"} disabled={busy || reason.trim().length < minLength} onClick={() => void go(a.run)} data-testid={a.testId}>{a.label}</Button>)}
      </div>
    </div>
  );
}

export function VerificationDecision({ requestId, name }: { requestId: string; name: string }) {
  return <ReasonAction id={`vr-${requestId}`} label="Reason (kept in the audit log, shown to moderators only)" actions={[
    { label: `Verify ${name}`, testId: "verify-approve", run: (reason) => decideVerificationAction({ requestId, approve: true, reason }) },
    { label: "Don't verify", tone: "secondary", testId: "verify-reject", run: (reason) => decideVerificationAction({ requestId, approve: false, reason }) },
  ]} />;
}

export function RevokeVerification({ membershipId, name }: { membershipId: string; name: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="min-h-12 font-semibold text-ember-700 underline" data-testid="verify-revoke-open">Withdraw verification</button>;
  return <ReasonAction id={`rv-${membershipId}`} label={`Why withdraw ${name}'s verification?`} actions={[{ label: "Withdraw now", tone: "danger", testId: "verify-revoke", run: (reason) => revokeVerificationAction({ membershipId, reason }) }]} />;
}

export function HeldPhotoDecision({ photoId }: { photoId: string }) {
  return <ReasonAction id={`hp-${photoId}`} label="Reason" actions={[
    { label: "Remove photo", tone: "danger", testId: "held-remove", run: (reason) => moderatePhotoAction(photoId, "remove", reason) },
    { label: "It's fine — restore", tone: "secondary", testId: "held-restore", run: (reason) => moderatePhotoAction(photoId, "restore", reason) },
  ]} />;
}

const NEXT: Record<ReportStatus, ReportStatus[]> = { new: ["reviewing"], reviewing: ["referred", "closed"], referred: ["closed"], closed: ["reviewing"] };
const NEXT_LABEL: Record<string, string> = { "new>reviewing": "Start reviewing", "reviewing>referred": "Mark as referred", "reviewing>closed": "Close", "referred>closed": "Close", "closed>reviewing": "Reopen" };

export function ReportWorkflow({ id, status, version }: { id: string; status: ReportStatus; version: number }) {
  const router = useRouter();
  const [to, setTo] = useState<ReportStatus | null>(null);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; stale: boolean } | null>(null);

  const go = async () => {
    if (!to) return;
    setBusy(true);
    setError(null);
    try {
      const r = await transitionReportAction({ id, to, reason, version, referralConfirmed: confirmed });
      if (r.ok) {
        setTo(null);
        setReason("");
        setConfirmed(false);
        router.refresh();
      } else {
        const stale = r.code === "conflict";
        setError({ stale, message: stale ? "Another moderator updated this report while you were working. Your reason is still here — reload to see the current status, then decide again." : r.message });
      }
    } catch {
      setError({ stale: false, message: "We couldn't reach Ranew. Nothing changed — try again." });
    }
    setBusy(false);
  };

  return (
    <div className="space-y-3" data-testid="report-workflow">
      <div className="flex flex-wrap gap-2">
        {NEXT[status].map((n) => (
          <button key={n} type="button" aria-pressed={to === n} onClick={() => { setTo(n); setError(null); }}
            className={cx("min-h-12 rounded-2xl px-4 font-semibold ring-1 ring-inset", to === n ? "bg-cocoa-900 text-cream-50 ring-cocoa-900" : "bg-white ring-cream-300")} data-testid={`to-${n}`}>{NEXT_LABEL[`${status}>${n}`]}</button>
        ))}
      </div>
      {to ? (
        <>
          <Field label={`Reason for moving to ${REPORT_STATUS_LABEL[to]}`} htmlFor="tr-reason" hint="Required. Visible to moderators only.">
            <Textarea id="tr-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} aria-describedby="tr-reason-hint" />
          </Field>
          {to === "referred" ? (
            <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-2xl bg-cream-100 p-3 ring-1 ring-inset ring-cream-300">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-[var(--color-ember-600)]" data-testid="referral-confirm" />
              <span><span className="font-semibold">A person has actually contacted the organisation</span><span className="block text-cocoa-700">Ranew never contacts authorities itself. Only mark this once you or another moderator has made the referral.</span></span>
            </label>
          ) : null}
          {error ? <Notice tone="error" title={error.stale ? "This report changed" : "Not saved"}>{error.message} {error.stale ? <button type="button" className="font-semibold underline" onClick={() => router.refresh()}>Reload</button> : null}</Notice> : null}
          <div className="flex gap-2">
            <Button type="button" disabled={busy || reason.trim().length < 3 || (to === "referred" && !confirmed)} onClick={() => void go()} data-testid="transition-save">{busy ? "Saving…" : "Confirm change"}</Button>
            <Button type="button" tone="secondary" onClick={() => setTo(null)}>Cancel</Button>
          </div>
        </>
      ) : null}
    </div>
  );
}

export function ReportMessage({ id, kind }: { id: string; kind: "note" | "update" }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unsafe = kind === "update" ? unsafeTextReason(body) : null;
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await (kind === "note" ? addReportNoteAction : addReportUpdateAction)({ id, body });
      if (r.ok) {
        setBody("");
        router.refresh();
      } else setError(r.message);
    } catch {
      setError("We couldn't reach Ranew. Your text is still here — try again.");
    }
    setBusy(false);
  };
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <Field label={kind === "note" ? "Add an internal note" : "Send an update to the reporter"} htmlFor={`rm-${kind}`}
        hint={kind === "note" ? "Moderators only. The reporter never sees notes." : "The reporter will read this. No names, addresses, contact details or accusations."} error={unsafe ? UNSAFE_HELP[unsafe] : undefined}>
        <Textarea id={`rm-${kind}`} value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={1000} aria-describedby={`rm-${kind}-hint`} />
      </Field>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button type="submit" tone="secondary" disabled={busy || !body.trim() || !!unsafe} data-testid={`send-${kind}`}>{busy ? "Saving…" : kind === "note" ? "Save note" : "Send update"}</Button>
    </form>
  );
}
