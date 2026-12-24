"use client";
// Guest Identify: three prepared photos. Tapping one runs the real pipeline on Ranew's server and shows whatever
// it returns, right or wrong. Guests cannot upload, and nothing can be saved or linked from here.
import Link from "next/link";
import { useState } from "react";
import type { IdentifyResponse } from "@/server/ai/identify";
import { CatPortrait } from "./CatPortrait";
import { Notice, cx } from "./ui";

type Result = IdentifyResponse & { ms: number };
const EXAMPLES = [
  { key: "a", label: "Example A", alt: "Prepared example photo A: a cat outdoors" },
  { key: "b", label: "Example B", alt: "Prepared example photo B: a cat outdoors" },
  { key: "c", label: "Example C", alt: "Prepared example photo C: a cat outdoors" },
];

export function IdentifyExamples() {
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string) {
    if (busy) return;
    setChosen(key);
    setBusy(true);
    setResult(null);
    setError(null);
    try {
      const res = await fetch(`/api/identify/example/${key}`, { method: "POST" });
      const body = (await res.json().catch(() => null)) as (Result & { error?: { message: string } }) | null;
      if (!res.ok || !body || body.error) setError(body?.error?.message ?? "That didn't work. Try again in a moment.");
      else setResult(body);
    } catch {
      setError("You seem to be offline. Try again when you're connected.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-testid="identify-examples">
      <Notice tone="info" title="Prepared examples">
        As a guest you can&apos;t upload a photo. Pick one of these test photos instead: Ranew runs its matching on it now and shows what it finds. Photo matching is an experimental preview and is often unsure or wrong.
      </Notice>
      <ul className="mt-4 grid grid-cols-3 gap-2">
        {EXAMPLES.map((e) => (
          <li key={e.key}>
            <button type="button" onClick={() => void run(e.key)} aria-pressed={chosen === e.key} disabled={busy} data-testid={`example-${e.key}`}
              className={cx("block w-full overflow-hidden rounded-xl border-2 text-left", chosen === e.key ? "border-ink" : "border-hairline")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- served by an access-checked route */}
              <img src={`/api/identify/example/${e.key}`} alt={e.alt} className="aspect-square w-full bg-cream-200 object-cover" />
              <span className="block px-2 py-2 text-center text-sm font-semibold text-ink">{e.label}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-5 min-h-24" aria-live="polite" data-testid="example-result">
        {busy ? <p className="font-semibold text-ink">Looking for possible matches… the first one can take a little longer while the model loads.</p> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        {result ? (
          <>
            <h2 className="font-display text-xl font-bold text-ink">
              {result.status === "candidates" ? (result.candidates.length === 1 ? "One possible match" : `${result.candidates.length} possible matches`)
                : result.status === "no_match" ? "No clear match"
                : result.status === "no_cat" ? "No cat found in this photo"
                : result.status === "multiple_cats" ? "More than one cat in this photo"
                : result.status === "no_references" ? "No reference photos to compare with yet"
                : "Matching isn't available right now"}
            </h2>
            <p className="text-sm text-muted">Computed just now in {(result.ms / 1000).toFixed(1)} s on Ranew&apos;s server. A suggestion, not an identification.</p>
            {result.status === "candidates" ? (
              <ul className="mt-2 divide-y divide-hairline border-y border-hairline">
                {result.candidates.map((c) => (
                  <li key={c.catId}>
                    <Link href={`/cats/${c.catId}`} className="flex min-h-16 items-center gap-3 py-2">
                      <CatPortrait photoId={c.portraitPhotoId} name={c.name} className="size-14 shrink-0 rounded-xl" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-ink">{c.name}</span>
                        <span className="block text-sm text-muted">Possible match{c.coat ? ` · ${c.coat}` : ""}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : result.status === "no_match" ? (
              <>
                <p className="mt-2 text-ink">Nothing looked close enough to call a possible match. A caretaker could add this cat as new or pick one from the list.</p>
                {result.similar.length ? (
                  <div data-testid="example-similar">
                    <h3 className="mt-3 font-semibold text-ink">Similar-looking cats, not a match</h3>
                    <ul className="mt-1 divide-y divide-hairline border-y border-hairline">
                      {result.similar.map((c) => (
                        <li key={c.catId}>
                          <Link href={`/cats/${c.catId}`} className="flex min-h-16 items-center gap-3 py-2">
                            <CatPortrait photoId={c.portraitPhotoId} name={c.name} className="size-14 shrink-0 rounded-xl" />
                            <span className="min-w-0 flex-1">
                              <span className="block font-semibold text-ink">{c.name}</span>
                              <span className="block text-sm text-muted">Looks similar{c.coat ? ` · ${c.coat}` : ""}</span>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            ) : result.status === "unavailable" ? (
              <p className="mt-2 text-ink">The matching model didn&apos;t answer ({result.reason ?? "no reason given"}). Nothing was guessed in its place.</p>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
