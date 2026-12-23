"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createCatAction, updateCatAction, type CatFormInput } from "@/app/actions/cats";
import { UNSAFE_HELP, unsafeTextReason } from "@/lib/safety";
import { Button, Field, Input, Notice, Select, Textarea } from "./ui";

export interface CatFormValues {
  name: string; aliases: string; zoneId: string; coat: string; markings: string; age: string; sterilised: "yes" | "no" | "unknown"; facts: string;
}

const split = (s: string) => s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);

export function CatForm({ zones, initial, edit, cancelHref }: {
  zones: { id: string; name: string }[];
  initial?: Partial<CatFormValues>;
  edit?: { id: string; version: number };
  cancelHref: string;
}) {
  const router = useRouter();
  const [v, setV] = useState<CatFormValues>({ name: "", aliases: "", zoneId: "", coat: "", markings: "", age: "", sterilised: "unknown", facts: "", ...initial });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof CatFormValues>(k: K) => (e: { target: { value: string } }) => setV((cur) => ({ ...cur, [k]: e.target.value }));
  const unsafe = unsafeTextReason([v.name, v.aliases, v.coat, v.markings, v.facts].join(" | "));

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    const payload: CatFormInput = {
      name: v.name, aliases: split(v.aliases), zoneId: v.zoneId || null, coat: v.coat || null, markings: v.markings || null,
      ageEstimateYears: v.age.trim() ? Number(v.age) : null, sterilised: v.sterilised, personalityFacts: split(v.facts),
    };
    try {
      const res = edit ? await updateCatAction(edit.id, edit.version, payload) : await createCatAction(payload);
      if (res.ok) {
        const id = edit ? edit.id : (res.data as { id: string }).id;
        router.push(`/cats/${id}?${edit ? "updated" : "created"}=1`);
        router.refresh();
        return;
      }
      setError(res.message);
    } catch {
      setError("We couldn't reach Ranew. Your details are still here — try again.");
    }
    setSaving(false);
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-4">
      <Field label="Name" htmlFor="name" hint="What neighbours call this cat. Names don't have to be unique.">
        <Input id="name" required maxLength={40} value={v.name} onChange={set("name")} aria-describedby="name-hint" />
      </Field>
      <Field label="Other names" htmlFor="aliases" hint="Nicknames, separated by commas.">
        <Input id="aliases" value={v.aliases} onChange={set("aliases")} aria-describedby="aliases-hint" />
      </Field>
      <Field label="Usual area" htmlFor="zone" hint="A broad zone only. Exact spots are kept separately for verified caretakers.">
        <Select id="zone" value={v.zoneId} onChange={set("zoneId")} aria-describedby="zone-hint">
          <option value="">Not sure</option>
          {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Coat" htmlFor="coat"><Input id="coat" maxLength={60} value={v.coat} onChange={set("coat")} placeholder="e.g. Brown tabby" /></Field>
        <Field label="Approximate age (years)" htmlFor="age" hint="Leave blank if unknown.">
          <Input id="age" type="number" inputMode="decimal" min={0} max={30} step={0.5} value={v.age} onChange={set("age")} aria-describedby="age-hint" />
        </Field>
      </div>
      <Field label="Markings" htmlFor="markings" hint="What helps tell this cat apart: ear tip, tail, patches.">
        <Input id="markings" maxLength={200} value={v.markings} onChange={set("markings")} aria-describedby="markings-hint" />
      </Field>
      <Field label="Sterilised?" htmlFor="sterilised">
        <Select id="sterilised" value={v.sterilised} onChange={set("sterilised")}>
          <option value="unknown">Unknown</option><option value="yes">Yes</option><option value="no">No</option>
        </Select>
      </Field>
      <Field label="Personality and habits" htmlFor="facts" hint="One true quirk per line. These are shared, and can be used to draft a bio.">
        <Textarea id="facts" rows={3} value={v.facts} onChange={set("facts")} aria-describedby="facts-hint" placeholder={"Waits by the benches\nCurious about bags"} />
      </Field>
      {unsafe ? <Notice tone="warning">{UNSAFE_HELP[unsafe]}</Notice> : null}
      {error ? <Notice tone="error" title="Not saved">{error}</Notice> : null}
      <div className="flex gap-2 pt-1">
        <Button type="submit" disabled={saving || !v.name.trim() || !!unsafe} className="flex-1">{saving ? "Saving…" : edit ? "Save changes" : "Add cat"}</Button>
        <Link href={cancelHref} className="inline-flex min-h-12 items-center rounded-2xl px-4 font-semibold text-cocoa-700 ring-1 ring-inset ring-cream-300">Cancel</Link>
      </div>
    </form>
  );
}
