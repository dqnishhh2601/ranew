"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { MapPin } from "lucide-react";
import { setCatLocationAction } from "@/app/actions/cats";
import { Button, Notice, Textarea } from "./ui";

/** Rendered only for verified caretakers — the description is never sent to anyone else. */
export function LocationCard({ catId, catName, location }: { catId: string; catName: string; location: { description: string; updatedByName: string; updatedText: string } | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(location?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    setError(null);
    const res = await setCatLocationAction(catId, text).catch(() => null);
    setSaving(false);
    if (!res?.ok) return setError(res?.message ?? "Couldn't save. Your text is still here.");
    setEditing(false);
    router.refresh();
  };
  return (
    <div className="rounded-2xl bg-sage-100/70 p-3.5 ring-1 ring-inset ring-sage-200" data-testid="exact-location">
      <p className="flex items-center gap-2 font-semibold text-sage-700"><MapPin className="size-5" aria-hidden="true" />Exact spot · verified caretakers only</p>
      {editing ? (
        <div className="mt-2 space-y-2">
          <label htmlFor="loc" className="sr-only">Exact spot for {catName}</label>
          <Textarea id="loc" rows={2} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
          <p className="text-sm text-cocoa-700">Visible only to verified caretakers in this neighbourhood. Never shown in the feed, summaries or photos.</p>
          {error ? <Notice tone="error">{error}</Notice> : null}
          <div className="flex gap-2">
            <Button onClick={save} disabled={saving || !text.trim()} className="flex-1">{saving ? "Saving…" : "Save spot"}</Button>
            <Button tone="secondary" onClick={() => setEditing(false)} disabled={saving}>Cancel</Button>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-1 text-cocoa-900 [overflow-wrap:anywhere]">{location ? location.description : "No exact spot recorded yet."}</p>
          {location ? <p className="mt-0.5 text-sm text-cocoa-700">Updated by {location.updatedByName} · {location.updatedText}</p> : null}
          <Button tone="secondary" className="mt-2" onClick={() => setEditing(true)}>{location ? "Update spot" : "Add exact spot"}</Button>
        </>
      )}
    </div>
  );
}
