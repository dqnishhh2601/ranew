"use client";
// Merge two profiles of the same cat: choose which to keep, choose field by field, see what will move, confirm.
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { mergeCatsAction, mergePreviewAction } from "@/app/actions/moderation";
import type { MergePreview } from "@/server/domain/moderation";
import { CatPortrait } from "./CatPortrait";
import { Button, Field, Notice, Select, cx } from "./ui";

export interface MergeCat { id: string; name: string; version: number; coat: string | null; markings: string | null; zoneName: string | null; sterilised: string; bio: string | null; portraitPhotoId: string | null; age: string | null }
type Side = "source" | "target";
type Key = "name" | "zone_id" | "coat" | "markings" | "age" | "sterilised" | "bio" | "portrait";
const FIELDS: { key: Key; label: string; show: (c: MergeCat) => string | null }[] = [
  { key: "name", label: "Name", show: (c) => c.name },
  { key: "coat", label: "Coat", show: (c) => c.coat },
  { key: "markings", label: "Markings", show: (c) => c.markings },
  { key: "zone_id", label: "Usual area", show: (c) => c.zoneName },
  { key: "age", label: "Age estimate", show: (c) => c.age },
  { key: "sterilised", label: "Sterilised", show: (c) => c.sterilised },
  { key: "bio", label: "Bio", show: (c) => c.bio },
  { key: "portrait", label: "Profile photo", show: (c) => (c.portraitPhotoId ? "Has a photo" : null) },
];

export function MergeTool({ cats }: { cats: MergeCat[] }) {
  const router = useRouter();
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [choices, setChoices] = useState<Partial<Record<Key, Side>>>({});
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const source = cats.find((c) => c.id === sourceId), target = cats.find((c) => c.id === targetId);

  const reset = () => { setPreview(null); setConfirmed(false); setError(null); };
  const loadPreview = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await mergePreviewAction({ source: sourceId, target: targetId });
      if (r.ok) setPreview(r.data);
      else setError(r.message);
    } catch {
      setError("We couldn't reach Ranew. Try again.");
    }
    setBusy(false);
  };
  const merge = async () => {
    if (!source || !target) return;
    setBusy(true);
    setError(null);
    try {
      const r = await mergeCatsAction({ source: source.id, target: target.id, sourceVersion: source.version, targetVersion: target.version, choices, confirmed: true });
      if (r.ok) {
        router.push(`/cats/${r.data.catId}?merged=1`);
        router.refresh();
        return;
      }
      setError(r.code === "conflict" ? "One of these profiles changed while you were working, so nothing was merged. Reload and check them again." : r.message);
    } catch {
      setError("We couldn't reach Ranew. Nothing was merged — try again.");
    }
    setBusy(false);
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Duplicate profile (will be folded in)" htmlFor="merge-source">
          <Select id="merge-source" value={sourceId} onChange={(e) => { setSourceId(e.target.value); reset(); }}>
            <option value="">Choose…</option>{cats.filter((c) => c.id !== targetId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Profile to keep" htmlFor="merge-target">
          <Select id="merge-target" value={targetId} onChange={(e) => { setTargetId(e.target.value); reset(); }}>
            <option value="">Choose…</option>{cats.filter((c) => c.id !== sourceId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
      </div>

      {source && target ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            {[source, target].map((c, i) => (
              <div key={c.id} className="rounded-[var(--radius-card)] bg-white p-3 text-center ring-1 ring-cream-200">
                <CatPortrait photoId={c.portraitPhotoId} name={c.name} className="mx-auto size-24 rounded-2xl" />
                <p className="mt-2 font-display text-lg font-semibold [overflow-wrap:anywhere]">{c.name}</p>
                <p className="text-sm text-cocoa-700">{i === 0 ? "Duplicate" : "Keeping"}</p>
              </div>
            ))}
          </div>
          <fieldset className="space-y-3">
            <legend className="font-display text-xl font-semibold">Which details should the kept profile have?</legend>
            {FIELDS.filter((f) => f.show(source) !== f.show(target)).map((f) => {
              const pick = choices[f.key] ?? "target";
              return (
                <div key={f.key}>
                  <p className="mb-1 font-semibold">{f.label}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {(["source", "target"] as Side[]).map((side) => {
                      const c = side === "source" ? source : target;
                      return (
                        <button key={side} type="button" aria-pressed={pick === side} onClick={() => { setChoices((x) => ({ ...x, [f.key]: side })); setConfirmed(false); }}
                          className={cx("min-h-12 rounded-2xl p-2 text-left ring-1 ring-inset [overflow-wrap:anywhere]", pick === side ? "bg-sage-100 ring-2 ring-sage-700" : "bg-white ring-cream-300")}>
                          {f.show(c) ?? <span className="text-cocoa-500">(empty)</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            <p className="text-sm text-cocoa-700">Names and aliases from both are kept as aliases. Neighbours&apos; notes are combined.</p>
          </fieldset>

          {!preview ? <Button type="button" onClick={() => void loadPreview()} disabled={busy} data-testid="merge-preview">{busy ? "Checking…" : "See what will move"}</Button> : (
            <div className="space-y-3 rounded-[var(--radius-card)] bg-cream-100 p-4 ring-1 ring-inset ring-cream-300" data-testid="merge-summary">
              <p className="font-semibold">Moving from {source.name} to {target.name}:</p>
              <ul className="list-disc pl-5"><li>{preview.care_logs} care log{preview.care_logs === 1 ? "" : "s"}</li><li>{preview.photos} photo{preview.photos === 1 ? "" : "s"}</li><li>{preview.follow_ups} follow-up{preview.follow_ups === 1 ? "" : "s"}</li></ul>
              <p className="text-cocoa-700">{source.name}&apos;s page will redirect to {target.name}. This can&apos;t be undone from the app.</p>
              <label className="flex min-h-12 cursor-pointer items-start gap-3">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-[var(--color-ember-600)]" data-testid="merge-confirm" />
                <span className="font-semibold">I&apos;m confident these are the same cat</span>
              </label>
              <Button type="button" tone="danger" disabled={!confirmed || busy} onClick={() => void merge()} data-testid="merge-go">{busy ? "Merging…" : `Merge into ${target.name}`}</Button>
            </div>
          )}
        </>
      ) : null}
      {error ? <Notice tone="error" title="Not merged">{error}</Notice> : null}
      <p><Link href="/moderation" className="inline-flex min-h-12 items-center font-semibold text-ember-700 underline">Cancel</Link></p>
    </div>
  );
}
