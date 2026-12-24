"use client";
import { useState } from "react";
import { CatMark, cx } from "./ui";

/** Private photo served through the authenticated media route; falls back to an illustration if it cannot load. */
export function CatPortrait({ photoId, name, className, size = "thumb", alt, eager }: { photoId: string | null; name: string; className?: string; size?: "thumb" | "full"; alt?: string; eager?: boolean }) {
  const [broken, setBroken] = useState(false);
  if (!photoId || broken) {
    return (
      <div role="img" aria-label={photoId ? `Photo of ${name} could not be loaded` : `No photo of ${name} yet`}
        className={cx("flex items-center justify-center bg-cream-200 text-apricot-400", className)}>
        <CatMark className="size-1/2" />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- private, access-checked route; the image optimiser must not cache it
    <img src={`/api/media/${photoId}${size === "thumb" ? "?s=thumb" : ""}`} alt={alt ?? `Photo of ${name}`} loading={eager ? "eager" : "lazy"} decoding="async"
      onError={() => setBroken(true)} className={cx("bg-cream-200 object-cover", className)} />
  );
}
