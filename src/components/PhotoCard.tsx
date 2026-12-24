"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Flag, Heart, Trash2 } from "lucide-react";
import { flagPhotoAction, likePhotoAction, removePhotoAction } from "@/app/actions/photos";
import type { PhotoItem } from "@/lib/types";
import { CatPortrait } from "./CatPortrait";
import { Button, Notice, Select, cx } from "./ui";

const FLAG_REASONS = [
  ["face_or_person", "A person or face is visible"],
  ["location_or_landmark", "It shows where this is (sign, landmark, building)"],
  ["identifier", "Door number, car plate or other identifier"],
  ["unsafe", "Upsetting or unsafe content"],
  ["other", "Something else"],
] as const;

export function PhotoCard({ photo, mine, when }: { photo: PhotoItem; mine: boolean; when: string }) {
  const router = useRouter();
  const [likes, setLikes] = useState(photo.likes);
  const [liked, setLiked] = useState(photo.likedByMe);
  // When the feed refreshes (another neighbour liked it), follow the server's numbers instead of the first render's.
  const [fromServer, setFromServer] = useState({ likes: photo.likes, likedByMe: photo.likedByMe });
  const [liking, setLiking] = useState(false);
  if (!liking && (fromServer.likes !== photo.likes || fromServer.likedByMe !== photo.likedByMe)) {
    setFromServer({ likes: photo.likes, likedByMe: photo.likedByMe });
    setLikes(photo.likes);
    setLiked(photo.likedByMe);
  }
  const [panel, setPanel] = useState<"flag" | "remove" | null>(null);
  const [reason, setReason] = useState<(typeof FLAG_REASONS)[number][0]>("face_or_person");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState<string | null>(null);

  const like = async () => {
    if (busy || liking) return;
    setLiking(true);
    const next = !liked;
    // optimistic, rolled back if the server says no
    setLiked(next);
    setLikes((n) => n + (next ? 1 : -1));
    setError(null);
    try {
      const r = await likePhotoAction(photo.id, next);
      if (r.ok) {
        setLiked(r.data.likedByMe);
        setLikes(r.data.likes);
      } else throw new Error(r.message);
    } catch (e) {
      setLiked(!next);
      setLikes((n) => n + (next ? -1 : 1));
      setError((e as Error).message || "Couldn't save that. Try again.");
    } finally {
      setLiking(false);
    }
  };

  const act = async (fn: () => Promise<{ ok: boolean; message?: string }>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      if (r.ok) {
        setGone(done);
        router.refresh();
      } else setError(r.message ?? "That didn't work. Try again.");
    } catch {
      setError("We couldn't reach Ranew. Try again.");
    }
    setBusy(false);
  };

  if (gone) return <li><Notice tone="success">{gone}</Notice></li>;

  return (
    <li className="overflow-hidden rounded-[var(--radius-card)] bg-white shadow-card ring-1 ring-cream-200" data-testid="photo-card">
      <CatPortrait photoId={photo.id} name={photo.catName ?? "a cat"} size="full" className="aspect-[4/3] w-full" alt={photo.caption ? `${photo.catName}: ${photo.caption}` : `Photo of ${photo.catName}`} />
      <div className="p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {photo.catId ? <Link href={`/cats/${photo.catId}`} className="font-display text-lg font-semibold underline decoration-cream-300 underline-offset-4">{photo.catName}</Link> : null}
            {photo.caption ? <p className="[overflow-wrap:anywhere]">{photo.caption}</p> : null}
            <p className="text-sm text-cocoa-700">{mine ? "You" : photo.ownerName} · {when}</p>
          </div>
          <button type="button" onClick={() => void like()} aria-pressed={liked} aria-label={liked ? `Unlike. ${likes} likes` : `Like. ${likes} likes`} data-testid="like-button"
            className={cx("inline-flex min-h-12 min-w-16 shrink-0 items-center justify-center gap-1.5 rounded-2xl px-3 font-semibold ring-1 ring-inset", liked ? "bg-ember-600 text-white ring-ember-700" : "bg-white text-cocoa-900 ring-cream-300")}>
            <Heart className={cx("size-5", liked && "fill-current")} aria-hidden="true" /><span data-testid="like-count">{likes}</span>
          </button>
        </div>
        <div className="mt-2 flex gap-2">
          {mine ? (
            <button type="button" onClick={() => setPanel(panel === "remove" ? null : "remove")} className="inline-flex min-h-12 items-center gap-1.5 rounded-2xl px-3 font-semibold text-cocoa-700 hover:bg-cream-100"><Trash2 className="size-4" aria-hidden="true" />Remove</button>
          ) : (
            <button type="button" onClick={() => setPanel(panel === "flag" ? null : "flag")} className="inline-flex min-h-12 items-center gap-1.5 rounded-2xl px-3 font-semibold text-cocoa-700 hover:bg-cream-100"><Flag className="size-4" aria-hidden="true" />Flag for review</button>
          )}
        </div>
        {panel === "flag" ? (
          <div className="mt-2 space-y-2 rounded-2xl bg-cream-100 p-3">
            <label htmlFor={`flag-${photo.id}`} className="font-semibold">What&apos;s the problem?</label>
            <Select id={`flag-${photo.id}`} value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
              {FLAG_REASONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </Select>
            <p className="text-sm text-cocoa-700">The photo is hidden straight away until a moderator looks. The person who shared it isn&apos;t told who flagged it.</p>
            <div className="flex gap-2">
              <Button type="button" disabled={busy} onClick={() => void act(() => flagPhotoAction(photo.id, reason), "Thanks — that photo is hidden until a moderator reviews it.")}>{busy ? "Sending…" : "Hide and send to moderators"}</Button>
              <Button type="button" tone="secondary" onClick={() => setPanel(null)}>Cancel</Button>
            </div>
          </div>
        ) : null}
        {panel === "remove" ? (
          <div className="mt-2 space-y-2 rounded-2xl bg-cream-100 p-3">
            <p>Remove this photo for everyone? The file is deleted and this can&apos;t be undone.</p>
            <div className="flex gap-2">
              <Button type="button" tone="danger" disabled={busy} onClick={() => void act(() => removePhotoAction(photo.id), "Your photo was removed.")}>{busy ? "Removing…" : "Remove photo"}</Button>
              <Button type="button" tone="secondary" onClick={() => setPanel(null)}>Keep it</Button>
            </div>
          </div>
        ) : null}
        {error ? <Notice tone="error" className="mt-2">{error}</Notice> : null}
      </div>
    </li>
  );
}
