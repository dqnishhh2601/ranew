"use client";
import { useState } from "react";
import { CatMark, cx } from "@/components/ui";

/**
 * The cat's current approved portrait, fetched through the access-checked media route on every view.
 * The card never keeps its own copy: a photo that is removed or held simply stops arriving, and the
 * drawn placeholder takes its place.
 */
export function Portrait({ photoId, name, focus, size = "medium", className }: {
  photoId: string | null; name: string; focus?: { x: number; y: number } | null; size?: "thumb" | "medium"; className?: string;
}) {
  const [broken, setBroken] = useState(false);
  if (!photoId || broken) {
    return (
      <div role="img" aria-label={photoId ? `Photo of ${name} could not be loaded` : `No photo of ${name} yet`}
        className={cx("flex items-center justify-center bg-apricot/50 text-ink", className)}>
        <CatMark className="size-1/2" />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- private, access-checked route; the image optimiser must not cache it
    <img src={`/api/media/${photoId}?s=${size}`} alt={`Photo of ${name}`} loading="lazy" decoding="async" onError={() => setBroken(true)}
      style={focus && size === "medium" ? { objectPosition: `${Math.round(focus.x * 100)}% ${Math.round(focus.y * 100)}%` } : undefined}
      className={cx("bg-apricot/50 object-cover", className)} />
  );
}
