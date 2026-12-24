"use client";
// Log care. A common single feeding from a profile is three taps with no typing:
// "Log care" → "Fed" → "Save". Drafts live in memory only; the request id makes retries harmless.
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Check, Clock, EyeOff, Eye } from "lucide-react";
import { logCareAction, repeatWarningShownAction } from "@/app/actions/care";
import { amountText } from "@/lib/format";
import { UNSAFE_HELP, unsafeTextReason } from "@/lib/safety";
import { DETAIL_LABEL, DETAILS, EVENT_LABEL, EVENT_TYPES, FOLLOW_UP_CATEGORIES, FOLLOW_UP_LABEL, UNITS, type EventType, type FollowUpCategory, type Unit } from "@/lib/types";
import { CatPortrait } from "./CatPortrait";
import { EVENT_ICON } from "./EventIcon";
import { Button, Field, Notice, Select, Textarea, cx, inputClass } from "./ui";

export interface RecentLine { id: string; type: EventType; text: string; mine: boolean; minutesAgo: number }
export interface LogDraft {
  actions?: EventType[];
  amount?: number | null;
  unit?: Unit | null;
  groomDetail?: string | null;
  vetDetail?: string | null;
  /** null = the words didn't say; the person must choose before saving */
  seen?: boolean | null;
  localTime?: string | null;
  note?: string;
  followUp?: { category: FollowUpCategory; note: string } | null;
  /** pre-fills the follow-up fields but leaves the choice to the person */
  followUpOffer?: { category: FollowUpCategory; note: string } | null;
  source?: "manual" | "smart_text" | "smart_voice";
}

const PRESETS: { amount: number; unit: Unit }[] = [
  { amount: 0.5, unit: "can" }, { amount: 1, unit: "can" }, { amount: 1, unit: "pouch" }, { amount: 1, unit: "scoop" },
];

export function LogCareForm({ cat, timeZoneLabel, nowLocal, recent, initial, cancelHref, suggested, suggestedNote, onSaved }: {
  cat: { id: string; name: string; portraitPhotoId: string | null };
  timeZoneLabel: string;
  nowLocal: string;
  recent: RecentLine[];
  initial?: LogDraft;
  cancelHref: string;
  /** actions offered (not selected) by the smart-log second opinion */
  suggested?: EventType[];
  suggestedNote?: string;
  onSaved?: () => void;
}) {
  const router = useRouter();
  // one id per form instance: retries and double taps reuse it, so they can never create a second log
  const [requestId] = useState(() => crypto.randomUUID());
  const warned = useRef(false);

  const [actions, setActions] = useState<EventType[]>(initial?.actions ?? []);
  const [amount, setAmount] = useState<number | null>(initial?.amount ?? null);
  const [unit, setUnit] = useState<Unit | null>(initial?.unit ?? null);
  const [customAmount, setCustomAmount] = useState(initial?.amount != null && !PRESETS.some((p) => p.amount === initial.amount && p.unit === initial.unit));
  const [groomDetail, setGroomDetail] = useState<string | null>(initial?.groomDetail ?? null);
  const [vetDetail, setVetDetail] = useState<string | null>(initial?.vetDetail ?? null);
  const [seen, setSeen] = useState<boolean | null>(initial?.seen === undefined ? true : initial.seen);
  const [customTime, setCustomTime] = useState(!!initial?.localTime);
  const [localTime, setLocalTime] = useState(initial?.localTime ?? nowLocal);
  const [note, setNote] = useState(initial?.note ?? "");
  const [wantFollowUp, setWantFollowUp] = useState(!!initial?.followUp);
  const [fuCategory, setFuCategory] = useState<FollowUpCategory>(initial?.followUp?.category ?? initial?.followUpOffer?.category ?? "observation");
  const [fuNote, setFuNote] = useState(initial?.followUp?.note ?? initial?.followUpOffer?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; auth: boolean } | null>(null);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  const has = (t: EventType) => actions.includes(t);
  const toggle = (t: EventType) => {
    setActions((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
    if (t === "seen" && !has("seen")) setSeen(true);
  };
  const seenLocked = has("seen");
  const effectiveSeen: boolean | null = seenLocked ? true : seen;

  const similar = useMemo(() => recent.filter((r) => actions.includes(r.type)), [recent, actions]);
  const repeatFeed = similar.some((r) => r.type === "fed" && !r.mine && r.minutesAgo <= 180);
  useEffect(() => {
    if (!repeatFeed || warned.current) return;
    warned.current = true;
    void repeatWarningShownAction(cat.id);
  }, [repeatFeed, cat.id]);
  const noteUnsafe = unsafeTextReason(note);
  const fuUnsafe = wantFollowUp ? unsafeTextReason(fuNote) : null;
  const futureTime = customTime && localTime > nowLocal;

  const review = useMemo(() => {
    const parts = EVENT_TYPES.filter((t) => actions.includes(t)).map((t) => {
      if (t === "fed") return [EVENT_LABEL.fed, amountText(amount, unit)].filter(Boolean).join(" ");
      if (t === "groomed" && groomDetail) return `Groomed (${DETAIL_LABEL[groomDetail].toLowerCase()})`;
      if (t === "vet" && vetDetail) return `Vet (${DETAIL_LABEL[vetDetail].toLowerCase()})`;
      return EVENT_LABEL[t];
    });
    return parts.join(" · ");
  }, [actions, amount, unit, groomDetail, vetDetail]);

  const canSave = actions.length > 0 && effectiveSeen !== null && !saving && !noteUnsafe && !fuUnsafe && !futureTime;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const res = await logCareAction({
        catId: cat.id,
        requestId,
        actions: actions.map((t) => ({
          type: t,
          amount: t === "fed" ? amount : null,
          unit: t === "fed" ? unit : null,
          detail: t === "groomed" ? groomDetail : t === "vet" ? vetDetail : null,
        })),
        localTime: customTime ? localTime : null,
        note: note.trim() || null,
        directlySeen: effectiveSeen === true,
        source: initial?.source ?? "manual",
        followUp: wantFollowUp ? { category: fuCategory, note: fuNote.trim() || null } : null,
        repeatWarningShown: repeatFeed,
      });
      if (res.ok) {
        onSaved?.();
        router.push(`/cats/${cat.id}?saved=${res.data.logIds.length}${res.data.followUpId ? "&followup=1" : ""}`);
        router.refresh();
        return; // keep the button disabled while navigating: nothing shows as saved until the server said so
      }
      setError({ message: res.message, auth: res.code === "auth" });
    } catch {
      setError({ message: "We couldn't reach Ranew. Your log is still here — check your connection and try again.", auth: false });
    }
    setSaving(false);
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-5" aria-label={`Log care for ${cat.name}`}>
      <div className="flex items-center gap-3 rounded-[var(--radius-card)] bg-white p-3 shadow-card ring-1 ring-cream-200">
        <CatPortrait photoId={cat.portraitPhotoId} name={cat.name} className="size-16 rounded-2xl" />
        <div className="min-w-0">
          <p className="text-sm font-semibold uppercase tracking-wider text-cocoa-500">Logging care for</p>
          <p className="font-display text-2xl font-semibold leading-tight [overflow-wrap:anywhere]">{cat.name}</p>
        </div>
      </div>

      <fieldset>
        <legend className="mb-2 font-semibold">What did you do? <span className="font-normal text-cocoa-700">Pick one or more.</span></legend>
        <div className="grid grid-cols-3 gap-2 min-[400px]:grid-cols-5">
          {EVENT_TYPES.map((t) => {
            const Icon = EVENT_ICON[t];
            const on = has(t);
            return (
              <button key={t} type="button" aria-pressed={on} onClick={() => toggle(t)}
                className={cx("relative flex min-h-20 flex-col items-center justify-center gap-1 rounded-2xl text-base font-semibold ring-1 ring-inset transition-colors",
                  on ? "bg-ember-600 text-white ring-ember-700" : "bg-white text-cocoa-900 ring-cream-300 hover:bg-cream-100")}>
                {on ? <Check className="absolute right-2 top-2 size-4" aria-hidden="true" /> : null}
                <Icon className="size-6" aria-hidden="true" />
                {EVENT_LABEL[t]}
              </button>
            );
          })}
        </div>
      </fieldset>

      {suggested?.some((t) => !has(t)) ? (
        <div className="rounded-2xl border-2 border-dashed border-apricot-300 bg-apricot-50 p-3" data-testid="smart-suggestions">
          <p className="text-sm font-semibold text-cocoa-900">{suggestedNote ?? "Possibly also:"}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {suggested.filter((t) => !has(t)).map((t) => (
              <button key={t} type="button" onClick={() => toggle(t)} className="min-h-12 rounded-full bg-white px-4 font-semibold ring-1 ring-inset ring-apricot-300">Add {EVENT_LABEL[t]}</button>
            ))}
          </div>
          <p className="mt-1.5 text-sm text-cocoa-700">Not added unless you tap it.</p>
        </div>
      ) : null}

      {similar.length > 0 ? (
        <Notice tone={repeatFeed ? "warning" : "info"} title={repeatFeed ? `${cat.name} was fed recently` : "Already logged recently"}>
          <ul className="mt-0.5 space-y-0.5">{similar.map((r) => <li key={r.id}>{r.text}</li>)}</ul>
          <p className="mt-1">{repeatFeed ? "You can still log yours if it's a separate feed." : "A separate event is fine to log."}</p>
        </Notice>
      ) : null}

      {has("fed") ? (
        <fieldset>
          <legend className="mb-2 font-semibold">How much? <span className="font-normal text-cocoa-700">Optional.</span></legend>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => {
              const on = !customAmount && amount === p.amount && unit === p.unit;
              return (
                <button key={`${p.amount}${p.unit}`} type="button" aria-pressed={on}
                  onClick={() => { setCustomAmount(false); if (on) { setAmount(null); setUnit(null); } else { setAmount(p.amount); setUnit(p.unit); } }}
                  className={cx("min-h-12 rounded-full px-4 font-semibold ring-1 ring-inset", on ? "bg-cocoa-900 text-cream-50 ring-cocoa-900" : "bg-white ring-cream-300")}>
                  {amountText(p.amount, p.unit)}
                </button>
              );
            })}
            <button type="button" aria-pressed={customAmount} onClick={() => { setCustomAmount((v) => !v); if (!customAmount) { setAmount(amount ?? 1); setUnit(unit ?? "can"); } }}
              className={cx("min-h-12 rounded-full px-4 font-semibold ring-1 ring-inset", customAmount ? "bg-cocoa-900 text-cream-50 ring-cocoa-900" : "bg-white ring-cream-300")}>
              Other
            </button>
          </div>
          {customAmount ? (
            <div className="mt-2 flex gap-2">
              <label className="sr-only" htmlFor="amount">Amount</label>
              <input id="amount" type="number" inputMode="decimal" min={0.25} max={5000} step={0.25} value={amount ?? ""} onChange={(e) => setAmount(e.target.value ? Number(e.target.value) : null)} className={cx(inputClass, "w-28")} />
              <label className="sr-only" htmlFor="unit">Unit</label>
              <Select id="unit" value={unit ?? "can"} onChange={(e) => setUnit(e.target.value as Unit)} className="flex-1">
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </Select>
            </div>
          ) : null}
        </fieldset>
      ) : null}

      {has("groomed") ? <DetailPicker legend="What kind of grooming?" options={DETAILS.groomed} value={groomDetail} onChange={setGroomDetail} /> : null}
      {has("vet") ? <DetailPicker legend="What kind of vet visit?" options={DETAILS.vet} value={vetDetail} onChange={setVetDetail} /> : null}

      <fieldset>
        <legend className="mb-2 font-semibold">Did you see {cat.name} yourself?</legend>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={effectiveSeen === true} onClick={() => setSeen(true)}
            className={cx("flex min-h-14 items-center justify-center gap-2 rounded-2xl px-3 font-semibold ring-1 ring-inset", effectiveSeen === true ? "bg-sage-100 text-sage-700 ring-sage-700" : "bg-white ring-cream-300")}>
            <Eye className="size-5" aria-hidden="true" />Yes, I saw {cat.name}
          </button>
          <button type="button" aria-pressed={effectiveSeen === false} disabled={seenLocked} onClick={() => setSeen(false)}
            className={cx("flex min-h-14 items-center justify-center gap-2 rounded-2xl px-3 font-semibold ring-1 ring-inset disabled:opacity-50", effectiveSeen === false ? "bg-dusk-100 text-dusk-700 ring-dusk-700" : "bg-white ring-cream-300")}>
            <EyeOff className="size-5" aria-hidden="true" />No, didn&apos;t see
          </button>
        </div>
        <p className="mt-1.5 text-sm text-cocoa-700">
          {effectiveSeen === null ? <strong className="font-semibold text-ember-700">Your words didn&apos;t say — please choose one.</strong> : effectiveSeen ? `This updates when ${cat.name} was last seen.` : `Food left without a sighting won't update when ${cat.name} was last seen.`}
        </p>
      </fieldset>

      <div>
        <p className="mb-2 font-semibold">When?</p>
        {customTime ? (
          <div>
            <label htmlFor="when" className="sr-only">Time of the event ({timeZoneLabel})</label>
            <input id="when" type="datetime-local" value={localTime} max={nowLocal} onChange={(e) => setLocalTime(e.target.value)} className={inputClass} />
            <p className="mt-1.5 text-sm text-cocoa-700">Neighbourhood time ({timeZoneLabel}). <button type="button" className="font-semibold text-ember-700 underline" onClick={() => { setCustomTime(false); setLocalTime(nowLocal); }}>Use now instead</button></p>
            {futureTime ? <p role="alert" className="mt-1 text-sm font-semibold text-alert-700">The time can&apos;t be in the future.</p> : null}
          </div>
        ) : (
          <button type="button" onClick={() => setCustomTime(true)} className="flex min-h-12 w-full items-center justify-between rounded-2xl bg-white px-4 ring-1 ring-inset ring-cream-300">
            <span className="flex items-center gap-2 font-semibold"><Clock className="size-5 text-cocoa-700" aria-hidden="true" />Just now</span>
            <span className="text-sm font-semibold text-ember-700 underline underline-offset-4">Change time</span>
          </button>
        )}
      </div>

      <Field label={<>Note <span className="font-normal text-cocoa-700">— optional, shared with neighbours</span></>} htmlFor="note"
        hint="Keep it to what you observed. No addresses, phone numbers or names of people." error={noteUnsafe ? UNSAFE_HELP[noteUnsafe] : undefined}>
        <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} rows={2} aria-describedby="note-hint" aria-invalid={!!noteUnsafe} />
      </Field>
      {noteUnsafe === "accusation" ? <Notice tone="info">Worried about how a cat is being treated? <Link href={`/report?cat=${cat.id}`} className="font-semibold underline">Send a private report</Link> instead — only moderators see it.</Notice> : null}

      <div className="rounded-2xl bg-cream-100 p-3 ring-1 ring-inset ring-cream-300">
        <label className="flex min-h-12 cursor-pointer items-center gap-3">
          <input type="checkbox" checked={wantFollowUp} onChange={(e) => setWantFollowUp(e.target.checked)} className="size-6 accent-[var(--color-ember-600)]" />
          <span className="font-semibold">Ask a neighbour to follow up</span>
        </label>
        {initial?.followUpOffer && !wantFollowUp ? (
          <p className="mt-1 text-cocoa-900" data-testid="follow-up-offer">You mentioned <strong className="font-semibold">“{initial.followUpOffer.note}”</strong>. Tick this if you&apos;d like a neighbour to take a look. It stays an observation, not a diagnosis.</p>
        ) : null}
        {wantFollowUp ? (
          <div className="mt-2 space-y-3">
            <p className="text-sm text-cocoa-700">Opens a shared “someone please look” note. It&apos;s an observation, not a diagnosis — possible concern, consider a vet.</p>
            <Field label="About" htmlFor="fu-cat">
              <Select id="fu-cat" value={fuCategory} onChange={(e) => setFuCategory(e.target.value as FollowUpCategory)}>
                {FOLLOW_UP_CATEGORIES.map((c) => <option key={c} value={c}>{FOLLOW_UP_LABEL[c]}</option>)}
              </Select>
            </Field>
            <Field label="What you noticed" htmlFor="fu-note" error={fuUnsafe ? UNSAFE_HELP[fuUnsafe] : undefined}>
              <Textarea id="fu-note" value={fuNote} onChange={(e) => setFuNote(e.target.value)} maxLength={200} rows={2} />
            </Field>
          </div>
        ) : null}
      </div>

      {!online ? <Notice tone="offline" title="You're offline">Your log stays on this screen. Save once you&apos;re back online.</Notice> : null}
      {error ? (
        <Notice tone="error" title="Not saved">
          {error.message}{" "}
          {error.auth ? <a href="/sign-in?expired=1" target="_blank" rel="noreferrer" className="font-semibold underline">Sign in in a new tab</a> : null}
        </Notice>
      ) : null}

      <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 -mx-4 border-t border-cream-200 bg-cream-50/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:bottom-0">
        <p className="mb-2 min-h-6 text-cocoa-900" aria-live="polite" data-testid="log-review">
          {actions.length ? <><strong className="font-semibold">{review}</strong> · {customTime ? "at the time above" : "just now"} · {effectiveSeen === null ? "seen? — choose above" : effectiveSeen ? `saw ${cat.name}` : `didn't see ${cat.name}`}</> : <span className="text-cocoa-700">Choose what you did to continue.</span>}
        </p>
        <div className="flex gap-2">
          <Button type="submit" disabled={!canSave} className="flex-1" data-testid="save-log">
            {saving ? "Saving…" : error ? "Try again" : repeatFeed ? "Save anyway" : "Save"}
          </Button>
          <Link href={cancelHref} className="inline-flex min-h-12 items-center rounded-2xl px-4 font-semibold text-cocoa-700 ring-1 ring-inset ring-cream-300">Cancel</Link>
        </div>
      </div>
    </form>
  );
}

function DetailPicker({ legend, options, value, onChange }: { legend: string; options: readonly string[]; value: string | null; onChange: (v: string | null) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 font-semibold">{legend} <span className="font-normal text-cocoa-700">Optional.</span></legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(value === o ? null : o)}
            className={cx("min-h-12 rounded-full px-4 font-semibold ring-1 ring-inset", value === o ? "bg-cocoa-900 text-cream-50 ring-cocoa-900" : "bg-white ring-cream-300")}>
            {DETAIL_LABEL[o]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
