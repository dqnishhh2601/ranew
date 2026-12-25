"use client";
import { useEffect, useRef, useState } from "react";
import { CatMark, cx } from "@/components/ui";

/**
 * The cat's current approved portrait, fetched through the access-checked media route on every view.
 * The card never keeps its own copy: a photo that is removed or held simply stops arriving, and the
 * drawn placeholder takes its place.
 */
export function Portrait({ photoId, name, focus, size = "medium", className, whole = false, onRatio }: {
  photoId: string | null; name: string; focus?: { x: number; y: number } | null; size?: "thumb" | "medium"; className?: string;
  /** Show a wide photograph uncut: the whole picture stands on the foot of the frame and a soft, out-of-focus copy
   *  of the same picture fills the space above it, so a cat lying down is not cropped to its face. Upright
   *  photographs are unchanged. Nothing is generated or retouched: both layers are the one approved photo. */
  whole?: boolean;
  /** Told the photograph's width ÷ height once it has loaded, so a frame can take a shape that suits it. */
  onRatio?: (ratio: number) => void;
}) {
  const [broken, setBroken] = useState(false);
  const [ratio, setRatio] = useState<number | null>(null);
  const img = useRef<HTMLImageElement>(null);
  const told = useRef(onRatio);
  useEffect(() => { told.current = onRatio; }, [onRatio]);
  const measure = (el: HTMLImageElement | null) => { if (el?.naturalWidth && el.naturalHeight) { const r = el.naturalWidth / el.naturalHeight; setRatio(r); told.current?.(r); } };
  useEffect(() => { if (img.current?.complete) measure(img.current); }, [photoId]); // loaded before hydration
  if (!photoId || broken) {
    return (
      <div role="img" aria-label={photoId ? `Photo of ${name} could not be loaded` : `No photo of ${name} yet`}
        className={cx("flex items-center justify-center bg-apricot/50 text-ink", className)}>
        <CatMark className="size-1/2" />
      </div>
    );
  }
  const src = `/api/media/${photoId}?s=${size}`;
  const at = focus && size === "medium" ? { objectPosition: `${Math.round(focus.x * 100)}% ${Math.round(focus.y * 100)}%` } : undefined;
  if (!whole) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- private, access-checked route; the image optimiser must not cache it
      <img ref={img} src={src} alt={`Photo of ${name}`} loading="lazy" decoding="async" onError={() => setBroken(true)} onLoad={(e) => measure(e.currentTarget)} style={at} className={cx("bg-apricot/50 object-cover", className)} />
    );
  }
  const wide = ratio !== null && ratio > 1.15;
  return (
    <div className={cx("relative overflow-hidden bg-apricot/50", className)} data-whole={wide ? "1" : "0"}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the same approved photo, out of focus, behind itself */}
      {wide ? <img src={src} alt="" aria-hidden="true" decoding="async" className="absolute inset-0 size-full scale-150 object-cover object-top blur-2xl" /> : null}
      {/* a wash of warm light over the soft copy, so the space above the cat reads as a sunlit wall and not as haze */}
      {wide ? <div aria-hidden="true" className="absolute inset-0" style={{ background: "linear-gradient(to bottom, rgb(253 246 228 / 0.78), rgb(253 246 228 / 0.45) 50%, rgb(253 246 228 / 0.15) 80%)" }} /> : null}
      {/* eslint-disable-next-line @next/next/no-img-element -- private, access-checked route; the image optimiser must not cache it */}
      <img ref={img} src={src} alt={`Photo of ${name}`} loading="lazy" decoding="async" onError={() => setBroken(true)} onLoad={(e) => measure(e.currentTarget)}
        style={wide
          ? { aspectRatio: String(ratio), objectPosition: `${Math.round((focus?.x ?? 0.5) * 100)}% 50%`, maskImage: "linear-gradient(to bottom, transparent 0, #000 22%)", WebkitMaskImage: "linear-gradient(to bottom, transparent 0, #000 22%)" }
          : at}
        className={cx("object-cover transition-opacity duration-200 motion-reduce:transition-none", wide ? "absolute inset-x-0 bottom-0 max-h-full min-h-[64%] w-full" : "size-full", ratio === null && "opacity-0")} />
    </div>
  );
}
