// Daily summary. Facts and wording come from the status engine; the local model only chooses the order
// (and may add one short lead line that must pass a grounding check). Every line is bound to a cat id and
// the engine's reason codes, so the model cannot introduce a cat, a reason or a number.
import { z } from "zod";
import { grounded, stems } from "@/lib/grounding";
import { unsafeTextReason } from "@/lib/safety";
import { reasonText, type Reason } from "@/lib/status";
import type { CatWithStatus, Today } from "../domain/today";
import { extractJson, generateText, type AiFailure, type ChatMessage } from "./worker";

export interface SummaryLine { catId: string; name: string; reasons: Reason[]; text: string }
export interface DailySummary {
  source: "ai" | "template";
  /** why the template was used, when it was */
  fallback: AiFailure | "rejected" | "nothing_to_rank" | null;
  lead: string;
  /** "ai" only when the model wrote the lead and it passed the grounding check; otherwise it is the engine's own headline */
  leadSource: "ai" | "template";
  lines: SummaryLine[];
  model: string | null;
  revision: number;
  day: string;
}

const MAX_LINES = 6;

function line(c: CatWithStatus): SummaryLine {
  return { catId: c.id, name: c.name, reasons: c.status.reasons, text: c.status.reasons.map((r) => reasonText(r, c.status)).join(" · ") };
}

export function templateSummary(today: Pick<Today, "attention" | "cats" | "revision">, day: string, fallback: DailySummary["fallback"] = null): DailySummary {
  const total = today.cats.length;
  const n = today.attention.length;
  const lead = total === 0 ? "No cats in the field guide yet."
    : n === 0 ? `All ${total} cats have a feeding and a recent sighting logged today.`
      : `${n} of ${total} cats could use a neighbour's attention.`;
  return { source: "template", fallback, lead, leadSource: "template", lines: today.attention.slice(0, MAX_LINES).map(line), model: null, revision: today.revision, day };
}

const KEYS = "ABCDEF";
const REASON_HINT: Record<Reason, string> = {
  follow_up_open: "a neighbour asked for someone to check on this cat",
  not_seen: "no confirmed sighting for days",
  no_feed_today: "no feeding logged yet today",
};

export function buildMessages(cats: CatWithStatus[]): ChatMessage[] {
  const rows = cats.map((c, i) => `${KEYS[i]}: ${c.name} — ${c.status.reasons.map((r) => REASON_HINT[r]).join("; ")}${c.status.daysSinceSeen != null && c.status.reasons.includes("not_seen") ? ` (${c.status.daysSinceSeen} days)` : ""}`);
  return [
    {
      role: "system",
      content: `You help neighbours who look after community cats decide who to check on first.
Reply with one JSON object only: {"order": ["B","A",...], "lead": "one short friendly sentence"}
"order" lists every letter once, most pressing first. A cat someone asked to be checked comes before a cat that is only missing a feeding log.
"lead" names the first cat only and uses only the facts given. No advice, no diagnosis, no places.`,
    },
    { role: "user", content: rows.join("\n") },
  ];
}

const outSchema = z.object({ order: z.array(z.string().max(2)).max(12), lead: z.string().max(200).nullish() });
const LEAD_GLUE = new Set("first check needs need attention please start let give some care today yet ask asked someone waiting wait feeding sighting logged log follow up open confirmed since most pressing priority begin could use help".split(" "));

/** Validate model output against the engine facts. Returns null when it must be rejected. */
export function applyModelOrder(raw: string, cats: CatWithStatus[]): { ordered: CatWithStatus[]; lead: string | null } | null {
  const parsed = outSchema.safeParse(extractJson(raw));
  if (!parsed.success) return null;
  const seen = new Set<number>();
  const ordered: CatWithStatus[] = [];
  for (const k of parsed.data.order) {
    const i = KEYS.indexOf(k.trim().toUpperCase());
    if (k.trim().length !== 1 || i < 0 || i >= cats.length) return null; // refers to something that is not in the facts
    if (seen.has(i)) continue;
    seen.add(i);
    ordered.push(cats[i]);
  }
  if (ordered.length === 0) return null;
  for (let i = 0; i < cats.length; i++) if (!seen.has(i)) ordered.push(cats[i]); // anything left keeps the engine's order
  // the model may not bury an open follow-up under a cat that only lacks a feeding log
  const rank = (c: CatWithStatus) => (c.status.reasons.includes("follow_up_open") ? 0 : 1);
  ordered.sort((a, b) => rank(a) - rank(b)); // stable: keeps the model's order within each group

  let lead: string | null = (parsed.data.lead ?? "").trim().replace(/\s+/g, " ") || null;
  if (lead) {
    const first = ordered[0];
    const allowed = stems(`${first.name} ${first.status.daysSinceSeen ?? ""}`);
    const otherNames = cats.filter((c) => c.id !== first.id).some((c) => new RegExp(`\\b${c.name}\\b`, "i").test(lead!));
    if (lead.length > 120 || otherNames || unsafeTextReason(lead) || !new RegExp(`\\b${first.name}\\b`, "i").test(lead) || !grounded(lead, allowed, LEAD_GLUE).ok) lead = null;
  }
  return { ordered, lead };
}

type CacheEntry = { at: number; value: Promise<DailySummary> };
const cache = new Map<string, CacheEntry>();

/** One summary per neighbourhood, local day and shared-data revision. Concurrent callers share one generation. */
export function dailySummary(neighbourhoodId: string, day: string, today: Pick<Today, "attention" | "cats" | "revision">, onRun?: (s: DailySummary, ms: number) => void): Promise<DailySummary> {
  const key = `${neighbourhoodId}:${day}:${today.revision}`;
  const hit = cache.get(key);
  if (hit) return hit.value;
  const value = generate(today, day, onRun);
  cache.set(key, { at: Date.now(), value });
  // a failed generation is not cached for long: the next viewer may find the model available again
  void value.then((s) => {
    if (s.source === "template" && s.fallback && s.fallback !== "nothing_to_rank") setTimeout(() => cache.get(key)?.value === value && cache.delete(key), 60_000).unref?.();
  });
  if (cache.size > 60) for (const [k, v] of cache) if (Date.now() - v.at > 6 * 3_600_000 || cache.size > 60) cache.delete(k);
  return value;
}

export function clearSummaryCache(): void {
  cache.clear();
}

async function generate(today: Pick<Today, "attention" | "cats" | "revision">, day: string, onRun?: (s: DailySummary, ms: number) => void): Promise<DailySummary> {
  const cats = today.attention.slice(0, MAX_LINES);
  if (cats.length < 2) {
    const s = templateSummary(today, day, "nothing_to_rank");
    return s;
  }
  const run = await generateText(buildMessages(cats), { maxTokens: 60, timeoutMs: 25_000 });
  let out: DailySummary;
  if (!run.ok) out = templateSummary(today, day, run.reason);
  else {
    const applied = applyModelOrder(run.data.text, cats);
    if (!applied) out = templateSummary(today, day, "rejected");
    else {
      const base = templateSummary(today, day);
      out = { ...base, source: "ai", fallback: null, model: run.model, lines: applied.ordered.map(line), lead: applied.lead ?? base.lead, leadSource: applied.lead ? "ai" : "template" };
    }
  }
  onRun?.(out, run.ms);
  return out;
}
