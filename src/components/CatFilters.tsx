"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { cx, inputClass } from "./ui";

const FILTERS = [
  { value: "", label: "All" },
  { value: "needs_care", label: "Needs care" },
  { value: "not_seen", label: "Not seen" },
  { value: "ok", label: "OK" },
];

/** Search and status filter live in the URL, so Back restores them (and the scroll position). */
export function CatFilters({ counts }: { counts: Record<string, number> }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const status = sp.get("status") ?? "";
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // What the person has asked for so far. Kept outside the URL snapshot because two changes can land before
  // the first navigation commits (type, then tap a filter straight away) and neither may undo the other.
  const want = useRef({ q: sp.get("q") ?? "", status: sp.get("status") ?? "" });

  const push = (next: { q?: string; status?: string }) => {
    want.current = { ...want.current, ...next };
    const params = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(want.current)) {
      if (v) params.set(k, v);
      else params.delete(k);
    }
    const qs = params.toString();
    router.replace(qs ? `${path}?${qs}` : path, { scroll: false });
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <div className="space-y-3">
      <div className="relative" role="search">
        <label htmlFor="cat-search" className="sr-only">Search cats by name, nickname, coat or markings</label>
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-cocoa-500" aria-hidden="true" />
        <input id="cat-search" type="search" enterKeyHint="search" autoComplete="off" value={q} placeholder="Name, nickname, coat or markings"
          onChange={(e) => {
            const v = e.target.value;
            setQ(v);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => push({ q: v.trim() }), 250);
          }}
          className={cx(inputClass, "pl-12 pr-12 [&::-webkit-search-cancel-button]:hidden")} />
        {q ? (
          <button type="button" aria-label="Clear search" onClick={() => { clearTimeout(timer.current); setQ(""); push({ q: "" }); }}
            className="absolute right-1 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-cocoa-700">
            <X className="size-5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => {
          const active = status === f.value;
          return (
            <button key={f.value} type="button" aria-pressed={active} onClick={() => { clearTimeout(timer.current); push({ q: q.trim(), status: f.value }); }}
              className={cx("min-h-12 shrink-0 rounded-full px-4 text-[0.95rem] font-semibold ring-1 ring-inset",
                active ? "bg-cocoa-900 text-cream-50 ring-cocoa-900" : "bg-surface text-cocoa-700 ring-cream-300")}>
              {f.label} <span className={active ? "text-cream-200" : "text-cocoa-500"}>{counts[f.value || "all"] ?? 0}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
