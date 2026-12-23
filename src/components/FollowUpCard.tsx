"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Hand, HeartPulse } from "lucide-react";
import { followUpAction } from "@/app/actions/care";
import { FOLLOW_UP_LABEL, type FollowUpItem } from "@/lib/types";
import { unsafeTextReason, UNSAFE_HELP } from "@/lib/safety";
import { Button, Notice, Textarea, cx } from "./ui";

/** A shared care follow-up. "I'll check" is a promise to look, not a completed action. */
export function FollowUpCard({ item, viewerId, isModerator, when, showCat = true }: { item: FollowUpItem; viewerId: string; isModerator: boolean; when: string; showCat?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [text, setText] = useState("");
  const mine = item.assigneeId === viewerId;
  const unsafe = unsafeTextReason(text);

  const run = (action: "claim" | "release" | "resolve" | "reopen", body?: string) =>
    start(async () => {
      setError(null);
      const res = await followUpAction(item.id, action, body);
      if (!res.ok) setError(res.message);
      else {
        setResolving(false);
        setText("");
      }
      router.refresh(); // on conflict this shows who got there first
    });

  return (
    <div className={cx("rounded-2xl p-3.5 ring-1 ring-inset", item.state === "resolved" ? "bg-sage-100/60 ring-sage-200" : "bg-apricot-100/70 ring-apricot-300")}>
      <div className="flex items-start gap-3">
        <HeartPulse className="mt-0.5 size-5 shrink-0 text-ember-700" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-cocoa-900">
            {showCat ? <Link href={`/cats/${item.catId}`} className="underline underline-offset-4">{item.catName}</Link> : null}
            {showCat ? " · " : ""}{FOLLOW_UP_LABEL[item.category]}
          </p>
          {item.note ? <p className="mt-0.5 text-cocoa-900 [overflow-wrap:anywhere]">“{item.note}”</p> : null}
          <p className="mt-1 text-sm text-cocoa-700">
            Raised by {item.createdByName} · {when}
            {item.state === "claimed" ? <> · <strong className="font-semibold">{mine ? "You said you'll check" : `${item.assigneeName} said they'll check`}</strong></> : null}
            {item.state === "open" ? <> · <strong className="font-semibold">Nobody has picked this up yet</strong></> : null}
          </p>
          {item.state === "resolved" ? (
            <p className="mt-1 text-sm text-sage-700"><strong className="font-semibold">Resolved by {item.resolvedByName}:</strong> {item.resolution}</p>
          ) : null}
        </div>
      </div>

      {error ? <Notice tone="warning" className="mt-3">{error}</Notice> : null}

      {resolving ? (
        <div className="mt-3 space-y-2">
          <label htmlFor={`res-${item.id}`} className="block text-sm font-semibold">What did you observe?</label>
          <Textarea id={`res-${item.id}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={280} rows={3}
            placeholder="e.g. Ear looks clean today, no scratching while I watched" />
          <p className="text-sm text-cocoa-700">An observation, not a diagnosis. For anything about a person&apos;s actions, use a private report.</p>
          {unsafe ? <Notice tone="warning">{UNSAFE_HELP[unsafe]}</Notice> : null}
          <div className="flex gap-2">
            <Button disabled={pending || text.trim().length < 3 || !!unsafe} onClick={() => run("resolve", text)} className="flex-1">{pending ? "Saving…" : "Mark resolved"}</Button>
            <Button tone="secondary" disabled={pending} onClick={() => setResolving(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {item.state === "open" ? (
            <Button disabled={pending} onClick={() => run("claim")} className="flex-1"><Hand className="size-5" aria-hidden="true" />{pending ? "Saving…" : "I'll check"}</Button>
          ) : null}
          {item.state === "claimed" && (mine || isModerator) ? (
            <Button tone="secondary" disabled={pending} onClick={() => run("release")}>{mine ? "I can't after all" : "Release"}</Button>
          ) : null}
          {item.state !== "resolved" ? (
            <Button tone="secondary" disabled={pending} onClick={() => setResolving(true)} className={item.state === "claimed" && mine ? "flex-1" : ""}>Resolve with an observation</Button>
          ) : (
            <Button tone="secondary" disabled={pending} onClick={() => run("reopen")}>Reopen</Button>
          )}
        </div>
      )}
    </div>
  );
}
