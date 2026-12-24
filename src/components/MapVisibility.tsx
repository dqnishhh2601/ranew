"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { setCatMapHiddenAction } from "@/app/actions/moderation";
import { Button, Field, Input, Notice, SectionTitle } from "./ui";

/** Moderator control: take a cat off the map (or put it back). The cat stays in lists as "Area hidden". */
export function MapVisibility({ catId, name, hidden }: { catId: string; name: string; hidden: boolean }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await setCatMapHiddenAction({ catId, hidden: !hidden, reason }).catch(() => null);
    setBusy(false);
    if (!res || !res.ok) { setError(res?.message ?? "That didn't save. Try again."); return; }
    setReason("");
    router.refresh();
  }
  return (
    <section aria-labelledby="map-vis" data-testid="map-visibility">
      <SectionTitle id="map-vis">Map</SectionTitle>
      <p className="text-muted">
        {hidden ? `${name} is hidden from the map and shows as “Area hidden” in lists.` : `${name} appears on the map in the broad area of the latest sighting.`} Only moderators see this control; each change is written to the audit log.
      </p>
      <form onSubmit={submit} className="mt-3 space-y-3">
        <Field label="Reason" htmlFor="map-reason" hint="Kept in the moderation audit log, not shown on the profile.">
          <Input id="map-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} required minLength={3} />
        </Field>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Button type="submit" tone="secondary" disabled={busy}>{busy ? "Saving…" : hidden ? "Show on the map again" : "Hide from the map"}</Button>
      </form>
    </section>
  );
}
