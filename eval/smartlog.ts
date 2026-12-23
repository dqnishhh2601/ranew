// npm run eval:smartlog [-- --no-llm] — rules vs local model vs hybrid on annotated phrases.
// The most important column is "false actions": something recorded that the writer did not say they did.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseSmartLog, type CatRef } from "../src/lib/smartlog/rules";
import { buildMessages, crossCheck, modelOnly } from "../src/server/ai/smartlog";
import type { EventType } from "../src/lib/types";

interface Phrase { set: "dev" | "heldout"; text: string; cat: string | null; actions: EventType[]; amount: number | null; unit: string | null; concern: boolean; seen: boolean | null; time: "now" | "stated" | "vague" }
const { phrases } = JSON.parse(readFileSync(path.join("eval", "smartlog-phrases.json"), "utf8")) as { phrases: Phrase[] };
const CATS: CatRef[] = ["Mochi", "Oreo", "Kopi", "Ginger", "Pepper", "Kaya"].map((name, i) => ({ id: String(i), name, aliases: name === "Oreo" ? ["Tux"] : [] }));
const NOW = { y: 2026, m: 12, d: 24, h: 15, min: 0 };
const useLlm = !process.argv.includes("--no-llm");

let generate: ((m: { role: "system" | "user" | "assistant"; content: string }[], o: { maxTokens: number; deadlineMs: number }) => Promise<{ text: string; ms: number; timedOut: boolean; model: string }>) | null = null;
if (useLlm) {
  process.env.RANEW_MODELS_DOWNLOAD ??= "0";
  generate = (await import("../worker/models")).generate;
}

const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
interface Score { n: number; actionsExact: number; falseActions: number; missedActions: number; phrasesWithFalse: number; cat: number; amount: number; concern: number; seen: number; time: number; invalid: number; ms: number[] }
const blank = (): Score => ({ n: 0, actionsExact: 0, falseActions: 0, missedActions: 0, phrasesWithFalse: 0, cat: 0, amount: 0, concern: 0, seen: 0, time: 0, invalid: 0, ms: [] });
const scores: Record<string, Record<string, Score>> = { rules: { dev: blank(), heldout: blank() }, model: { dev: blank(), heldout: blank() }, hybrid: { dev: blank(), heldout: blank() } };
const detail: unknown[] = [];

function tally(s: Score, p: Phrase, got: { actions: EventType[]; cat: string | null; amount?: number | null; unit?: string | null; concern: boolean; seen?: boolean | null; time?: string }, partial = false) {
  s.n++;
  if (same(got.actions, p.actions)) s.actionsExact++;
  const extra = got.actions.filter((a) => !p.actions.includes(a));
  s.falseActions += extra.length;
  if (extra.length) s.phrasesWithFalse++;
  s.missedActions += p.actions.filter((a) => !got.actions.includes(a)).length;
  if ((got.cat ?? null) === (p.cat === "ambiguous" ? null : p.cat)) s.cat++;
  if (got.concern === p.concern) s.concern++;
  if (!partial) {
    if ((got.amount ?? null) === p.amount && (got.unit ?? null) === p.unit) s.amount++;
    if ((got.seen ?? null) === p.seen) s.seen++;
    if (got.time === p.time) s.time++;
  }
}

let i = 0;
for (const p of phrases) {
  const r = parseSmartLog(p.text, CATS, NOW);
  const stated = r.actions.filter((a) => a.support === "stated");
  const fed = stated.find((a) => a.type === "fed");
  const rulesGot = { actions: stated.map((a) => a.type), cat: r.catId ? CATS[Number(r.catId)].name : null, amount: fed?.amount ?? null, unit: fed?.unit ?? null, concern: !!r.concern, seen: r.directlySeen, time: r.time.kind };
  tally(scores.rules[p.set], p, rulesGot);
  const row: Record<string, unknown> = { set: p.set, text: p.text, expected: { actions: p.actions, cat: p.cat }, rules: { ...rulesGot, offered: r.actions.filter((a) => a.support === "inferred").map((a) => a.type) } };

  if (generate) {
    const out = await generate(buildMessages(p.text, CATS), { maxTokens: 70, deadlineMs: 60_000 });
    const m = out.timedOut ? null : modelOnly(out.text);
    scores.model[p.set].ms.push(out.ms);
    if (!m) {
      scores.model[p.set].invalid++;
      tally(scores.model[p.set], p, { actions: [], cat: null, concern: false }, true);
    } else {
      const known = CATS.find((c) => c.name.toLowerCase() === (m.cat ?? "").toLowerCase())?.name ?? null;
      tally(scores.model[p.set], p, { actions: m.actions, cat: known, concern: m.concern }, true);
    }
    // hybrid as the app applies it: rules decide what is pre-selected; the model can only add offers.
    // "accepted" assumes the person ticks every offer — the worst case for false actions.
    const a = out.timedOut ? null : crossCheck(out.text, p.text, r);
    const offers = a?.suggestions.map((s) => s.type) ?? [];
    tally(scores.hybrid[p.set], p, { ...rulesGot, actions: [...new Set([...rulesGot.actions, ...offers])], concern: rulesGot.concern || !!a?.concern });
    row.model = { raw: out.text.slice(0, 200), parsed: m, ms: out.ms };
    row.hybrid = { offers, concern: a?.concern ?? null, dropped: a?.dropped ?? null };
  }
  detail.push(row);
  if (++i % 5 === 0) console.log(`[eval] ${i}/${phrases.length}`);
}

const fmt = (s: Score, full: boolean) => `${String(s.actionsExact).padStart(2)}/${s.n} exact · ${s.falseActions} false (${s.phrasesWithFalse} phrases) · ${s.missedActions} missed · cat ${s.cat}/${s.n} · concern ${s.concern}/${s.n}` + (full ? ` · amount ${s.amount}/${s.n} · seen ${s.seen}/${s.n} · time ${s.time}/${s.n}` : ` · unusable output ${s.invalid}`);
console.log("\nsystem   set       result");
for (const sys of ["rules", "model", "hybrid"]) {
  if (sys !== "rules" && !generate) continue;
  for (const set of ["dev", "heldout"]) console.log(`${sys.padEnd(8)} ${set.padEnd(9)} ${fmt(scores[sys][set], sys !== "model")}`);
}
const allMs = [...scores.model.dev.ms, ...scores.model.heldout.ms].sort((a, b) => a - b);
if (allMs.length) console.log(`model latency ms: median ${allMs[Math.floor(allMs.length / 2)]}, p90 ${allMs[Math.floor(allMs.length * 0.9)]}, max ${allMs[allMs.length - 1]}`);
mkdirSync(path.join("docs", "evidence"), { recursive: true });
writeFileSync(path.join("docs", "evidence", useLlm ? "smartlog-eval.json" : "smartlog-eval-rules-only.json"), JSON.stringify({
  generated_at: new Date().toISOString(), label: "exploratory — developer-written phrases, not field data",
  phrases: phrases.length, llm: useLlm ? "Qwen2.5-0.5B-Instruct q4 (local, CPU)" : null,
  hybrid_note: "hybrid = rule draft plus every model offer accepted (worst case); in the app offers are never pre-selected",
  scores, latency_ms: allMs.length ? { median: allMs[Math.floor(allMs.length / 2)], p90: allMs[Math.floor(allMs.length * 0.9)], max: allMs[allMs.length - 1] } : null, detail,
}, null, 1));
process.exit(0);
