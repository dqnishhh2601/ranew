"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { correctLogAction, restoreLogAction, voidLogAction } from "@/app/actions/care";
import { UNSAFE_HELP, unsafeTextReason } from "@/lib/safety";
import { DETAIL_LABEL, DETAILS, UNITS, type CareLogItem, type Unit } from "@/lib/types";
import { Button, Field, Input, Notice, Select, Textarea, inputClass, cx } from "./ui";

export function LogEditForm({ log, localTime, nowLocal, timeZoneLabel }: { log: CareLogItem; localTime: string; nowLocal: string; timeZoneLabel: string }) {
  const router = useRouter();
  const [amount, setAmount] = useState(log.amount == null ? "" : String(log.amount));
  const [unit, setUnit] = useState<Unit | "">(log.unit ?? "");
  const [detail, setDetail] = useState(log.detail ?? "");
  const [time, setTime] = useState(localTime);
  const [note, setNote] = useState(log.note ?? "");
  const [seen, setSeen] = useState(log.directlySeen);
  const [reason, setReason] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const unsafe = unsafeTextReason(note) ?? unsafeTextReason(voidReason);
  const canAmount = log.eventType === "fed" || log.eventType === "water";
  const details = DETAILS[log.eventType];

  const run = async (fn: () => Promise<{ ok: boolean; message?: string }>, success: string) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await fn();
      if (res.ok) {
        setDone(success);
        setConfirmVoid(false);
      } else setError(res.message ?? "Not saved.");
    } catch {
      setError("We couldn't reach Ranew. Your changes are still here — try again.");
    }
    setBusy(false);
    router.refresh();
  };

  if (log.voidedAt) {
    return (
      <div className="space-y-3">
        <Notice tone="warning" title="This log was removed">{log.voidReason ?? "No reason given."} It no longer counts towards status or summaries.</Notice>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Button tone="secondary" disabled={busy} onClick={() => run(() => restoreLogAction(log.id, log.version), "Log restored.")}>{busy ? "Restoring…" : "Restore this log"}</Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {done ? <Notice tone="success">{done}</Notice> : null}
      {error ? <Notice tone="error" title="Not saved">{error}</Notice> : null}
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        void run(() => correctLogAction({
          id: log.id, version: log.version, amount: canAmount && amount ? Number(amount) : null, unit: canAmount && amount && unit ? unit : null,
          note: note.trim() || null, detail: detail || null, localTime: time, directlySeen: seen, reason: reason.trim() || null,
        }), "Correction saved. The earlier version is kept in the history below.");
      }}>
        {canAmount ? (
          <div className="flex gap-2">
            <div className="w-28"><Field label="Amount" htmlFor="amount"><Input id="amount" type="number" inputMode="decimal" min={0.25} step={0.25} max={5000} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field></div>
            <div className="flex-1"><Field label="Unit" htmlFor="unit">
              <Select id="unit" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}><option value="">—</option>{UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</Select>
            </Field></div>
          </div>
        ) : null}
        {details.length ? (
          <Field label="Detail" htmlFor="detail">
            <Select id="detail" value={detail} onChange={(e) => setDetail(e.target.value)}><option value="">Not specified</option>{details.map((d) => <option key={d} value={d}>{DETAIL_LABEL[d]}</option>)}</Select>
          </Field>
        ) : null}
        <Field label="When it happened" htmlFor="time" hint={`Neighbourhood time (${timeZoneLabel}).`}>
          <input id="time" type="datetime-local" max={nowLocal} value={time} onChange={(e) => setTime(e.target.value)} className={inputClass} aria-describedby="time-hint" />
        </Field>
        {log.eventType !== "seen" ? (
          <label className="flex min-h-12 items-center gap-3">
            <input type="checkbox" checked={seen} onChange={(e) => setSeen(e.target.checked)} className="size-6 accent-[var(--color-ember-600)]" />
            <span className="font-semibold">I saw {log.catName} myself</span>
          </label>
        ) : null}
        <Field label="Note" htmlFor="note" error={unsafeTextReason(note) ? UNSAFE_HELP[unsafeTextReason(note)!] : undefined}>
          <Textarea id="note" rows={2} maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Field label="Why the change?" htmlFor="reason" hint="Optional. Shown in the edit history.">
          <Input id="reason" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby="reason-hint" />
        </Field>
        <Button type="submit" disabled={busy || !!unsafe || time > nowLocal} className="w-full">{busy ? "Saving…" : "Save correction"}</Button>
      </form>

      <div className={cx("rounded-2xl p-3.5 ring-1 ring-inset", confirmVoid ? "bg-alert-100 ring-alert-700/25" : "bg-cream-100 ring-cream-300")}>
        <p className="font-semibold">Logged by mistake?</p>
        <p className="text-sm text-cocoa-700">Removing keeps the entry in the history (struck through) but stops it counting.</p>
        {confirmVoid ? (
          <div className="mt-2 space-y-2">
            <Field label="Reason" htmlFor="void-reason">
              <Input id="void-reason" maxLength={200} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="e.g. Wrong cat" />
            </Field>
            <div className="flex gap-2">
              <Button tone="danger" disabled={busy || voidReason.trim().length < 3 || !!unsafe} className="flex-1"
                onClick={() => run(() => voidLogAction(log.id, log.version, voidReason), "Log removed.")}>{busy ? "Removing…" : "Remove this log"}</Button>
              <Button tone="secondary" disabled={busy} onClick={() => setConfirmVoid(false)}>Keep it</Button>
            </div>
          </div>
        ) : (
          <Button tone="secondary" className="mt-2" onClick={() => setConfirmVoid(true)}>Remove this log…</Button>
        )}
      </div>
    </div>
  );
}
