"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { requestVerificationAction } from "@/app/actions/moderation";
import { Button, Field, Notice, Textarea } from "./ui";

export function VerificationRequest() {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await requestVerificationAction(note);
      if (r.ok) return router.refresh();
      setError(r.message);
    } catch {
      setError("We couldn't reach Ranew. Try again.");
    }
    setBusy(false);
  };
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <Field label={<>Anything moderators should know? <span className="font-normal text-cocoa-700">— optional</span></>} htmlFor="verify-note" hint="For example, how long you've been helping. Don't include contact details.">
        <Textarea id="verify-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={400} rows={3} aria-describedby="verify-note-hint" />
      </Field>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button type="submit" disabled={busy} data-testid="verify-request">{busy ? "Sending…" : "Ask to be verified"}</Button>
    </form>
  );
}
