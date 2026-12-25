"use client";
// Character bio: draft from approved facts → preview → edit → approve. Nothing is saved until Approve.
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { NotebookPen } from "lucide-react";
import { approveBioAction, draftBioAction } from "@/app/actions/bio";
import { UNSAFE_HELP, unsafeTextReason } from "@/lib/safety";
import type { BioDraft, BioFact } from "@/server/ai/bio";
import { Button, Field, Notice, Textarea } from "./ui";

const FALLBACK_TEXT: Record<string, string> = {
  rejected: "The language model's draft used details that aren't in the approved facts, so it was discarded. This draft is assembled directly from the facts instead.",
  no_facts: "There are fewer than two approved facts, so this draft is assembled directly from what's there. Add markings or neighbours' notes to the profile for a fuller bio.",
  disabled: "This draft is assembled directly from the approved facts. Edit it freely before you approve it.",
  timeout: "The language model took too long, so this draft is assembled directly from the facts.",
  unavailable: "The language model isn't running, so this draft is assembled directly from the facts.",
  busy: "The language model is busy, so this draft is assembled directly from the facts.",
  invalid_output: "The language model's answer couldn't be used, so this draft is assembled directly from the facts.",
};

export function BioEditor({ cat, facts, canApprove }: { cat: { id: string; name: string; version: number; bio: string | null; bioFactRefs: string[] | null }; facts: BioFact[]; canApprove: boolean }) {
  const router = useRouter();
  const [text, setText] = useState(cat.bio ?? "");
  const [draft, setDraft] = useState<BioDraft | null>(null);
  const [edited, setEdited] = useState(false);
  const [busy, setBusy] = useState<"draft" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unsafe = unsafeTextReason(text);
  const refs = new Set(draft && !edited ? draft.refs : cat.bio === text ? cat.bioFactRefs ?? [] : []);

  const makeDraft = async () => {
    setBusy("draft");
    setError(null);
    try {
      const r = await draftBioAction(cat.id);
      if (r.ok) {
        setDraft(r.data);
        setText(r.data.text);
        setEdited(false);
      } else setError(r.message);
    } catch {
      setError("We couldn't reach Ranew. Try again — nothing was changed.");
    }
    setBusy(null);
  };

  const approve = async () => {
    setBusy("save");
    setError(null);
    try {
      const r = await approveBioAction({ catId: cat.id, version: cat.version, text });
      if (r.ok) {
        router.push(`/cats/${cat.id}?bio=1`);
        router.refresh();
        return;
      }
      setError(r.message);
    } catch {
      setError("We couldn't reach Ranew. Your text is still here — try again.");
    }
    setBusy(null);
  };

  return (
    <div className="space-y-5">
      <section aria-labelledby="facts-h">
        <h2 id="facts-h" className="font-display text-xl font-semibold">Approved facts</h2>
        <p className="text-cocoa-700">Drafts may only use what neighbours have already written on {cat.name}&apos;s profile.</p>
        {facts.length ? (
          <ul className="mt-2 space-y-1.5" data-testid="bio-facts">
            {facts.map((f) => (
              <li key={f.ref} className={`rounded-2xl px-3 py-2 ring-1 ring-inset ${refs.has(f.ref) ? "bg-sage-100 ring-sage-200" : "bg-surface ring-cream-300"}`}>
                <span className="text-sm font-semibold text-cocoa-700">{f.label}{refs.has(f.ref) ? " · used in this bio" : ""}</span>
                <span className="block [overflow-wrap:anywhere]">{f.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Notice tone="info" className="mt-2">No facts yet. <Link href={`/cats/${cat.id}/edit`} className="font-semibold underline">Add coat, markings or notes</Link> to the profile first.</Notice>
        )}
      </section>

      <Button type="button" tone="secondary" onClick={() => void makeDraft()} disabled={busy !== null || facts.length === 0} data-testid="bio-draft">
        <NotebookPen className="size-5" aria-hidden="true" />{busy === "draft" ? "Drafting… (up to 30 seconds)" : draft ? "Draft again" : "Draft a bio from these facts"}
      </Button>

      {draft ? (
        <Notice tone={draft.source === "ai" ? "success" : "info"} title={draft.source === "ai" ? "Draft written by the language model on Ranew's server" : "Draft assembled from the facts"}>
          <span data-testid="bio-source" data-source={draft.source}>
            {draft.source === "ai" ? "Every word was checked against the approved facts. Please read it before approving." : FALLBACK_TEXT[draft.fallback ?? "unavailable"]}
            {draft.fallback === "rejected" && draft.rejectedWords.length ? ` Unsupported: ${draft.rejectedWords.slice(0, 6).join(", ")}.` : ""}
          </span>
        </Notice>
      ) : null}

      <Field label="Bio" htmlFor="bio-text" hint={`${text.length}/280 · Shown on ${cat.name}'s profile to your neighbourhood. You can edit freely before approving.`} error={unsafe ? UNSAFE_HELP[unsafe] : undefined}>
        <Textarea id="bio-text" value={text} onChange={(e) => { setText(e.target.value); setEdited(true); }} rows={5} maxLength={280} aria-describedby="bio-text-hint" aria-invalid={!!unsafe} />
      </Field>

      {error ? <Notice tone="error" title="Not saved">{error}</Notice> : null}
      {!canApprove ? <Notice tone="info">Only the neighbour who added {cat.name}, or a moderator, can approve the bio. You can still draft one to suggest it.</Notice> : null}
      <div className="flex gap-2">
        <Button type="button" className="flex-1" onClick={() => void approve()} disabled={!canApprove || busy !== null || !!unsafe || text === (cat.bio ?? "")} data-testid="bio-approve">
          {busy === "save" ? "Saving…" : text.trim() ? "Approve and publish" : "Remove bio"}
        </Button>
        <Link href={`/cats/${cat.id}`} className="inline-flex min-h-12 items-center rounded-2xl px-4 font-semibold text-cocoa-700 border border-line">Cancel</Link>
      </div>
    </div>
  );
}
