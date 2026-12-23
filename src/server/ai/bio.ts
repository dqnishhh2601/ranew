// Character bio drafts. The model writes from approved profile facts only; a deterministic grounding check
// rejects any draft that uses a word the facts do not support (an invented trait, a breed, a sex, a place).
// A person previews, edits and approves before anything is saved.
import { grounded, sentences, stems } from "@/lib/grounding";
import { unsafeTextReason } from "@/lib/safety";
import type { CatDetail } from "@/lib/types";
import { generateText, type AiFailure, type ChatMessage } from "./worker";

export interface BioFact { ref: string; label: string; text: string }
export interface BioDraft {
  source: "ai" | "template";
  fallback: AiFailure | "rejected" | "no_facts" | null;
  text: string;
  /** fact refs the draft draws on */
  refs: string[];
  /** words that caused a model draft to be rejected (shown to the person for transparency) */
  rejectedWords: string[];
  model: string | null;
}

export function bioFacts(cat: Pick<CatDetail, "coat" | "markings" | "personalityFacts">): BioFact[] {
  const facts: BioFact[] = [];
  if (cat.coat) facts.push({ ref: "coat", label: "Coat", text: cat.coat });
  if (cat.markings) facts.push({ ref: "markings", label: "Markings", text: cat.markings });
  cat.personalityFacts.forEach((f, i) => facts.push({ ref: `fact:${i}`, label: "Neighbours' note", text: f }));
  return facts;
}

const PRONOUNS = /\b(she|her|hers|he|him|his|girl|boy|lady|gentleman|queen|tom|female|male)\b/i;

/** Which facts each sentence draws on; a sentence that draws on none (beyond the name) is unsupported. */
export function traceRefs(text: string, name: string, facts: BioFact[]): { refs: string[]; untraceable: string[] } {
  const refs = new Set<string>();
  const untraceable: string[] = [];
  const nameStems = stems(name);
  for (const s of sentences(text)) {
    const sStems = [...stems(s)].filter((x) => !nameStems.has(x));
    let hit = false;
    for (const f of facts) {
      const fStems = stems(f.text);
      if (sStems.some((x) => x.length > 2 && fStems.has(x))) {
        refs.add(f.ref);
        hit = true;
      }
    }
    if (!hit) untraceable.push(s);
  }
  return { refs: [...refs], untraceable };
}

export function validateBio(text: string, name: string, facts: BioFact[]): { ok: boolean; reasons: string[]; words: string[]; refs: string[] } {
  const reasons: string[] = [];
  const t = text.trim();
  if (t.length < 20 || t.length > 280) reasons.push("length");
  if (!new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(t)) reasons.push("name_missing");
  if (unsafeTextReason(t)) reasons.push("unsafe_text");
  const factText = facts.map((f) => f.text).join(" ");
  if (PRONOUNS.test(t) && !PRONOUNS.test(factText)) reasons.push("assumed_sex");
  const g = grounded(t, stems(`${name} ${factText}`));
  if (!g.ok) reasons.push("unsupported_words");
  const trace = traceRefs(t, name, facts);
  if (trace.untraceable.length) reasons.push("untraceable_sentence");
  return { ok: reasons.length === 0, reasons, words: g.unsupported, refs: trace.refs };
}

export function templateBio(name: string, facts: BioFact[]): string {
  const coat = facts.find((f) => f.ref === "coat")?.text;
  const markings = facts.find((f) => f.ref === "markings")?.text;
  const notes = facts.filter((f) => f.ref.startsWith("fact:")).map((f) => f.text.replace(/[.!\s]+$/, ""));
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  const parts: string[] = [];
  if (coat && markings) parts.push(`${name} is a ${lower(coat)} cat with ${lower(markings.replace(/[.!\s]+$/, ""))}.`);
  else if (coat) parts.push(`${name} is a ${lower(coat)} cat.`);
  else if (markings) parts.push(`${name}: ${lower(markings.replace(/[.!\s]+$/, ""))}.`);
  let out = parts.join(" ");
  for (const n of notes) {
    const next = `${out}${out ? " " : `${name}: `}${n.charAt(0).toUpperCase() + n.slice(1)}.`;
    if (next.length > 280) break;
    out = next;
  }
  return out;
}

export function buildMessages(name: string, facts: BioFact[]): ChatMessage[] {
  return [
    {
      role: "system",
      content: `Write a warm two-sentence profile for a community cat field guide.
Use ONLY the facts given. Do not add any trait, breed, age, sex, health detail or place. Say "they" instead of he or she. Plain text only, under 240 characters.`,
    },
    { role: "user", content: `Name: Biscuit\nFacts:\n- cream coat\n- dark tail tip\n- waits by the bench at dusk\n- shy with strangers` },
    { role: "assistant", content: "Biscuit is a cream cat with a dark tail tip. Shy with strangers, they often wait by the bench at dusk." },
    { role: "user", content: `Name: ${name}\nFacts:\n${facts.map((f) => `- ${f.text}`).join("\n")}` },
  ];
}

export async function draftBio(cat: Pick<CatDetail, "name" | "coat" | "markings" | "personalityFacts">, timeoutMs = 30_000): Promise<{ draft: BioDraft; ms: number }> {
  const facts = bioFacts(cat);
  const fallback = (why: BioDraft["fallback"], words: string[] = []): BioDraft => {
    const text = templateBio(cat.name, facts);
    return { source: "template", fallback: why, text, refs: traceRefs(text, cat.name, facts).refs, rejectedWords: words, model: null };
  };
  if (facts.length < 2) return { draft: fallback("no_facts"), ms: 0 };
  const run = await generateText(buildMessages(cat.name, facts), { maxTokens: 90, timeoutMs });
  if (!run.ok) return { draft: fallback(run.reason), ms: run.ms };
  const text = run.data.text.replace(/^["“]|["”]$/g, "").replace(/\s+/g, " ").trim();
  const v = validateBio(text, cat.name, facts);
  if (!v.ok) return { draft: fallback("rejected", v.words.length ? v.words : v.reasons), ms: run.ms };
  return { draft: { source: "ai", fallback: null, text, refs: v.refs, rejectedWords: [], model: run.model }, ms: run.ms };
}
