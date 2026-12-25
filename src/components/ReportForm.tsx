"use client";
// Report a concern. From an account holder it is confidential: the reporter and this neighbourhood's moderators only.
// A guest sends words only (no photo, no exact place, no wording help) and is told plainly who will read them.
// The draft lives in memory.
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Lock, Paperclip, PenLine, X } from "lucide-react";
import { submitReportAction } from "@/app/actions/reports";
import { unsafeTextReason } from "@/lib/safety";
import { REPORT_TYPES, REPORT_TYPE_LABEL, URGENCIES, type ReportType, type Urgency } from "@/lib/types";
import { Button, Field, Input, Notice, Select, Textarea, cx } from "./ui";

interface Helper { source: "ai" | "template"; fallback: string | null; text: string; flagged: string[] }
const URGENCY_LABEL: Record<Urgency, string> = { low: "Not urgent", normal: "Soon", urgent: "Urgent" };
const TYPE_HELP: Record<ReportType, string> = {
  welfare: "A cat looks unwell, injured or in need of help.",
  possible_abuse: "You saw something that may be harm or cruelty.",
  hazard: "Something in the area that could hurt cats.",
  other: "Anything else moderators should know privately.",
};
const GUEST_TYPE_HELP: Record<ReportType, string> = {
  welfare: "A cat looks unwell, injured or in need of help. Caretakers will read this.",
  possible_abuse: "You saw something that may be harm or cruelty. Only moderators read this kind.",
  hazard: "Something in the area that could hurt cats. Caretakers will read this.",
  other: "Anything else the caretakers here should know.",
};
const GUEST_UNSAFE: Record<string, string> = {
  coordinates: "This looks like map coordinates. Leave them out and pick a general area below instead.",
  link: "Links can't be included. Describe what you saw in words.",
  contact: "This looks like a phone number, email or handle. Leave contact details out: nobody will contact you outside this page.",
  address: "This looks like an address, block or unit number. Leave it out and pick a general area below instead.",
};

export function ReportForm({ cats, zones, initialCatId, nowLocal, timeZoneLabel, aiEnabled, guest = false }: {
  cats: { id: string; name: string }[]; zones: { id: string; name: string }[]; initialCatId: string | null; nowLocal: string; timeZoneLabel: string; aiEnabled: boolean;
  /** a visitor with no account: words only, read by the neighbourhood's verified caretakers and moderators */
  guest?: boolean;
}) {
  const router = useRouter();
  const [requestId] = useState(() => crypto.randomUUID()); // retries reuse it: one report per form
  const fileInput = useRef<HTMLInputElement>(null);

  const [type, setType] = useState<ReportType>("welfare");
  const [catId, setCatId] = useState(initialCatId ?? "");
  const [original, setOriginal] = useState("");
  const [helper, setHelper] = useState<Helper | null>(null);
  const [helperFor, setHelperFor] = useState("");
  const [useHelper, setUseHelper] = useState(false);
  const [reviewed, setReviewed] = useState("");
  const [helping, setHelping] = useState(false);
  const [observed, setObserved] = useState("");
  const [zoneId, setZoneId] = useState("");
  const [precise, setPrecise] = useState("");
  const [urgency, setUrgency] = useState<Urgency>("normal");
  const [evidence, setEvidence] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; auth: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const askHelper = async () => {
    setHelping(true);
    setNotice(null);
    try {
      const res = await fetch("/api/report-helper", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: original, consent: true }) });
      const data = (await res.json().catch(() => null)) as (Helper & { error?: { message: string } }) | null;
      if (!res.ok || !data || data.error) setNotice(data?.error?.message ?? "The wording helper isn't available right now. Your own words are fine to send.");
      else {
        setHelper(data);
        setHelperFor(original);
        setReviewed(data.text);
        setUseHelper(false);
      }
    } catch {
      setNotice("The wording helper isn't available right now. Your own words are fine to send.");
    }
    setHelping(false);
  };

  const attach = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setNotice(null);
    try {
      const body = new FormData();
      body.set("photo", file);
      const res = await fetch("/api/evidence", { method: "POST", body });
      const data = (await res.json().catch(() => null)) as { id?: string; error?: { message: string } } | null;
      if (data?.id) setEvidence((e) => [...e, data.id!]);
      else setNotice(data?.error?.message ?? "That photo couldn't be attached. You can still send the report.");
    } catch {
      setNotice("That photo couldn't be attached. You can still send the report.");
    }
    setUploading(false);
  };

  const detach = async (id: string) => {
    setEvidence((e) => e.filter((x) => x !== id));
    await fetch(`/api/evidence/${id}`, { method: "DELETE" }).catch(() => {});
  };

  const helperCurrent = helper && helperFor === original;
  const finalText = useHelper && helperCurrent ? reviewed.trim() : original.trim();
  const source = useHelper && helperCurrent ? (helper!.source === "template" ? "template" : reviewed.trim() === helper!.text ? "helper" : "helper_edited") : "original";
  // For a guest the database refuses contact details, links, coordinates and addresses; say so before they send.
  const guestReason = guest ? unsafeTextReason(original) : null;
  const guestUnsafe = guestReason && guestReason !== "accusation" ? GUEST_UNSAFE[guestReason] : null;
  const canSend = original.trim().length >= 5 && finalText.length >= 5 && !saving && !uploading && !(observed && observed > nowLocal) && !guestUnsafe;

  const send = async () => {
    if (!canSend) return;
    setSaving(true);
    setError(null);
    try {
      const r = await submitReportAction({
        requestId, type, catId: catId || null, original: original.trim(), reviewed: finalText, descriptionSource: source,
        observedLocal: observed || null, zoneId: zoneId || null, urgency, preciseLocation: precise.trim() || null, evidenceIds: evidence,
      });
      if (r.ok) {
        router.push(`/me/reports/${r.data.id}?sent=1`);
        router.refresh();
        return; // stays disabled while navigating: nothing shows as sent until the server confirmed it
      }
      setError({ message: r.message, auth: r.code === "auth" });
    } catch {
      setError({ message: "We couldn't reach Ranew. Your report is still here — check your connection and try again.", auth: false });
    }
    setSaving(false);
  };

  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void send(); }} aria-label="Report a concern">
      {guest ? (
        <Notice tone="info" title="Who reads this">
          <span className="flex gap-2" data-testid="report-guest-who"><Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span>This neighbourhood&apos;s verified caretakers and moderators, and you in this browser. Never the map or any shared page. &ldquo;Possible abuse&rdquo; goes to moderators only.</span></span>
          <span className="mt-1 block">This is the fictional demo: write about the demo cats, and leave out names, phone numbers and addresses.</span>
          <span className="mt-1 block">In immediate danger, contact your local emergency or animal welfare service. Ranew does not contact authorities.</span>
        </Notice>
      ) : (
        <Notice tone="info" title="Private">
          <span className="flex gap-2"><Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span>Only you and this neighbourhood&apos;s moderators can read this. It never appears in the feed, summaries or any shared page.</span></span>
          <span className="mt-1 block">If a cat or a person is in immediate danger, contact your local emergency or animal welfare service first. Ranew does not contact authorities for you.</span>
        </Notice>
      )}

      <fieldset>
        <legend className="mb-2 font-semibold">What kind of concern?</legend>
        <div className="grid grid-cols-2 gap-2">
          {REPORT_TYPES.map((t) => (
            <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)}
              className={cx("min-h-14 rounded-2xl px-3 text-left font-semibold ring-1 ring-inset", type === t ? "bg-cocoa-900 text-cream-50 ring-cocoa-900" : "bg-surface ring-cream-300")}>{REPORT_TYPE_LABEL[t]}</button>
          ))}
        </div>
        <p className="mt-1.5 text-sm text-cocoa-700" data-testid="report-type-help">{(guest ? GUEST_TYPE_HELP : TYPE_HELP)[type]}</p>
      </fieldset>

      <Field label={<>Which cat? <span className="font-normal text-cocoa-700">— optional</span></>} htmlFor="report-cat">
        <Select id="report-cat" value={catId} onChange={(e) => setCatId(e.target.value)}>
          <option value="">Not about one cat / not sure</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Field>

      <Field label="What did you observe?" htmlFor="report-text" hint="What you saw or heard, in your own words. Stick to what you observed yourself." error={guestUnsafe ?? undefined}>
        <Textarea id="report-text" value={original} onChange={(e) => setOriginal(e.target.value)} rows={5} maxLength={guest ? 1000 : 4000} required aria-describedby="report-text-hint" />
      </Field>

      {guest ? null : <div className="rounded-2xl bg-cream-100 p-3 border border-line">
        <p className="font-semibold">Wording help <span className="font-normal text-cocoa-700">— optional</span></p>
        <p className="text-sm text-cocoa-700">Suggests a calmer, factual version using only your own words. {aiEnabled ? "It runs on this server's own language model — your text isn't sent to any outside service." : "This only removes judgement words; it does not rewrite your sentence."} Your original is always kept.</p>
        <Button type="button" tone="secondary" className="mt-2" onClick={() => void askHelper()} disabled={helping || original.trim().length < 5} data-testid="report-helper">
          {aiEnabled ? <PenLine className="size-5" aria-hidden="true" /> : null}{helping ? "Working… (up to 30 seconds)" : helperCurrent ? "Suggest again" : "Suggest neutral wording"}
        </Button>
        {helper && !helperCurrent ? <p className="mt-2 text-sm text-cocoa-700">You changed your text, so the earlier suggestion was set aside.</p> : null}
        {helperCurrent ? (
          <div className="mt-3 space-y-2" data-testid="report-helper-result" data-source={helper!.source}>
            <p className="text-sm font-semibold text-cocoa-700">
              {helper!.source === "ai" ? "Suggested by the model on Ranew's server (checked: nothing added that you didn't write)" : helper!.fallback === "rejected" ? "The model's version added or changed details, so it was discarded. This version only removes judgement words:" : "Your words with judgement words removed:"}
            </p>
            {helper!.flagged.length ? <p className="text-sm text-cocoa-700">Words that read as judgement rather than observation: {helper!.flagged.join(", ")}.</p> : null}
            <label htmlFor="report-reviewed" className="sr-only">Suggested wording (you can edit it)</label>
            <Textarea id="report-reviewed" value={reviewed} onChange={(e) => setReviewed(e.target.value)} rows={4} maxLength={4000} />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" aria-pressed={!useHelper} onClick={() => setUseHelper(false)} className={cx("min-h-12 rounded-2xl px-3 font-semibold ring-1 ring-inset", !useHelper ? "bg-cocoa-900 text-cream-50 ring-cocoa-900" : "bg-surface ring-cream-300")}>Send my own words</button>
              <button type="button" aria-pressed={useHelper} onClick={() => setUseHelper(true)} className={cx("min-h-12 rounded-2xl px-3 font-semibold ring-1 ring-inset", useHelper ? "bg-cocoa-900 text-cream-50 ring-cocoa-900" : "bg-surface ring-cream-300")}>Send this version</button>
            </div>
            <p className="text-sm text-cocoa-700">Either way, moderators can also read your original text.</p>
          </div>
        ) : null}
      </div>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={<>When? <span className="font-normal text-cocoa-700">— optional</span></>} htmlFor="report-when" hint={`Leave blank if you're not sure. Neighbourhood time (${timeZoneLabel}).`} error={observed && observed > nowLocal ? "This can't be in the future." : undefined}>
          <Input id="report-when" type="datetime-local" value={observed} max={nowLocal} onChange={(e) => setObserved(e.target.value)} />
        </Field>
        <Field label={<>General area <span className="font-normal text-cocoa-700">— optional</span></>} htmlFor="report-zone">
          <Select id="report-zone" value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            <option value="">Not sure</option>
            {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </Select>
        </Field>
      </div>

      {guest ? null : <Field label={<>Exact place <span className="font-normal text-cocoa-700">— optional, extra protected</span></>} htmlFor="report-precise"
        hint="Stored separately. Only moderators who are also verified caretakers can read it — other moderators see the report without it.">
        <Input id="report-precise" value={precise} onChange={(e) => setPrecise(e.target.value)} maxLength={300} autoComplete="off" aria-describedby="report-precise-hint" />
      </Field>}

      <fieldset>
        <legend className="mb-2 font-semibold">How urgent is it?</legend>
        <div className="grid grid-cols-3 gap-2">
          {URGENCIES.map((u) => (
            <button key={u} type="button" aria-pressed={urgency === u} onClick={() => setUrgency(u)}
              className={cx("min-h-12 rounded-2xl px-2 font-semibold ring-1 ring-inset", urgency === u ? (u === "urgent" ? "bg-alert-700 text-white ring-alert-700" : "bg-cocoa-900 text-cream-50 ring-cocoa-900") : "bg-surface ring-cream-300")}>{URGENCY_LABEL[u]}</button>
          ))}
        </div>
        <p className="mt-1.5 text-sm text-cocoa-700">{guest ? "Caretakers and moderators are volunteers" : "Moderators are volunteers"} and may not see this straight away, even when marked urgent.</p>
      </fieldset>

      {guest ? <p className="text-sm text-cocoa-700" data-testid="report-guest-limits">Guests send words only: no photo and no exact place. A caretaker login can add both.</p> : <div>
        <p className="mb-2 font-semibold">Photos <span className="font-normal text-cocoa-700">— optional, up to 3, private</span></p>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="evidence-file" onChange={(e) => { void attach(e.target.files?.[0]); e.target.value = ""; }} />
        <div className="flex flex-wrap gap-2">
          {evidence.map((id) => (
            <div key={id} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- private evidence, served by an access-checked route */}
              <img src={`/api/evidence/${id}`} alt="Attached photo" className="size-20 rounded-xl bg-cream-200 object-cover" />
              <button type="button" onClick={() => void detach(id)} aria-label="Remove attached photo" className="absolute -right-2 -top-2 flex size-8 items-center justify-center rounded-full bg-cocoa-900 text-white"><X className="size-4" aria-hidden="true" /></button>
            </div>
          ))}
          {evidence.length < 3 ? (
            <button type="button" onClick={() => fileInput.current?.click()} disabled={uploading} className="flex size-20 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-apricot-300 bg-surface text-sm font-semibold disabled:opacity-60">
              <Paperclip className="size-5" aria-hidden="true" />{uploading ? "Adding…" : "Add"}
            </button>
          ) : null}
        </div>
        <p className="mt-1.5 text-sm text-cocoa-700">Location data is removed. Only take photos if it is safe and legal to do so.</p>
      </div>}

      {notice ? <Notice tone="warning">{notice}</Notice> : null}
      {error ? (
        <Notice tone="error" title="Not sent">
          {error.message} {error.auth ? <a href="/sign-in?expired=1" target="_blank" rel="noreferrer" className="font-semibold underline">Sign in in a new tab</a> : null}
        </Notice>
      ) : null}

      <div className="sticky bottom-[var(--nav-h)] z-20 -mx-4 border-t border-line bg-paper px-4 py-3 sm:-mx-6 sm:px-6 lg:bottom-0">
        <p className="mb-2 text-sm text-cocoa-700" aria-live="polite">{finalText.length < 5 ? "Describe what you observed to continue." : guest ? (type === "possible_abuse" ? "Sending your words to this neighbourhood's moderators only." : "Sending your words to this neighbourhood's caretakers and moderators.") : `Sending ${source === "original" ? "your own words" : "the suggested wording (your original is kept too)"} to moderators only.`}</p>
        <div className="flex gap-2">
          <Button type="submit" disabled={!canSend} className="flex-1" data-testid="report-send">{saving ? "Sending…" : error ? "Try again" : guest ? "Send report" : "Send private report"}</Button>
          <Link href={guest ? "/" : "/me"} className="inline-flex min-h-12 items-center rounded-2xl px-4 font-semibold text-cocoa-700 border border-line">Cancel</Link>
        </div>
      </div>
    </form>
  );
}
