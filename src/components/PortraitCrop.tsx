"use client";
// Adjust the square crop used for a cat's small portraits. Three sliders (so it works by touch, mouse and keyboard
// alike) and live previews at the sizes the map, the strip and lists really use.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { setPhotoFocalAction } from "@/app/actions/photos";
import { Button, Notice, SectionTitle } from "./ui";

interface Crop { x: number; y: number; size: number }
const SIZES = [96, 56, 40];

export function PortraitCrop({ photoId, name, initial }: { photoId: string; name: string; initial: Crop | null }) {
  const router = useRouter();
  const [crop, setCrop] = useState<Crop>(initial ?? { x: 0.5, y: 0.5, size: 0.8 });
  const [dim, setDim] = useState<{ w: number; h: number } | null>(null);
  const [state, setState] = useState<{ kind: "idle" | "saving" | "saved" } | { kind: "error"; message: string }>({ kind: "idle" });
  const src = `/api/media/${photoId}?s=medium`;

  // The same arithmetic the server uses, so what is previewed is what gets cut.
  const box = dim ? (() => {
    const side = Math.max(32, crop.size * Math.min(dim.w, dim.h));
    return { side, left: Math.min(dim.w - side, Math.max(0, crop.x * dim.w - side / 2)), top: Math.min(dim.h - side, Math.max(0, crop.y * dim.h - side / 2)) };
  })() : null;

  async function save() {
    setState({ kind: "saving" });
    const res = await setPhotoFocalAction({ photoId, ...crop }).catch(() => null);
    if (!res || !res.ok) { setState({ kind: "error", message: res?.message ?? "That didn't save. Check your connection and try again." }); return; }
    setState({ kind: "saved" });
    router.refresh();
  }
  const slider = (id: string, label: string, key: keyof Crop, min: number, max: number) => (
    <div>
      <label htmlFor={id} className="flex justify-between text-sm font-semibold text-ink"><span>{label}</span><span className="tabular font-normal text-muted">{Math.round(crop[key] * 100)}%</span></label>
      <input id={id} type="range" min={min} max={max} step={0.01} value={crop[key]} onChange={(e) => { setCrop({ ...crop, [key]: Number(e.target.value) }); setState({ kind: "idle" }); }}
        className="mt-1 block h-12 w-full accent-[#a43f20]" />
    </div>
  );

  return (
    <section aria-labelledby="crop-title" data-testid="portrait-crop">
      <SectionTitle id="crop-title">Portrait crop</SectionTitle>
      <p className="mb-3 text-muted">Centre {name}&apos;s face. Keep people, door numbers, tags and anything that pinpoints a place out of the square.</p>
      <div className="flex flex-wrap items-end gap-4" aria-hidden="true">
        {SIZES.map((s) => (
          <div key={s} className="text-center">
            {/* a background image, scaled and shifted to the crop: nothing is laid out beyond the circle */}
            <div className="rounded-full bg-cream-200 bg-no-repeat" data-testid={`crop-preview-${s}`}
              style={{ width: s, height: s, ...(box && dim ? { backgroundImage: `url(${src})`, backgroundSize: `${dim.w * (s / box.side)}px ${dim.h * (s / box.side)}px`, backgroundPosition: `${-box.left * (s / box.side)}px ${-box.top * (s / box.side)}px` } : {}) }} />
            <p className="mt-1 text-xs text-muted">{s} px</p>
          </div>
        ))}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- used only to read the photo's proportions */}
      <img src={src} alt="" className="hidden" onLoad={(e) => setDim({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} ref={(el) => { if (el?.complete && el.naturalWidth && !dim) setDim({ w: el.naturalWidth, h: el.naturalHeight }); }} />
      <div className="mt-4 space-y-2">
        {slider("crop-x", "Left to right", "x", 0, 1)}
        {slider("crop-y", "Top to bottom", "y", 0, 1)}
        {slider("crop-size", "How much of the photo", "size", 0.1, 1)}
      </div>
      {state.kind === "error" ? <Notice tone="error" className="mt-3">{state.message}</Notice> : null}
      {state.kind === "saved" ? <Notice tone="success" className="mt-3">Crop saved. Small portraits now use it.</Notice> : null}
      <Button type="button" tone="secondary" className="mt-3" onClick={() => void save()} disabled={state.kind === "saving" || !dim} data-testid="crop-save">
        {state.kind === "saving" ? "Saving…" : "Save crop"}
      </Button>
    </section>
  );
}
