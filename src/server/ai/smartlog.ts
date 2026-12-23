// Smart log = deterministic rules first, local language model second.
// The model can only ADD unselected suggestions, and only when the words support them. It can never
// overturn a negation or a "not yet", change the cat, invent an amount or set a time.
import { z } from "zod";
import { normalise, type CatRef, type ParsedAction, type ParsedLog } from "@/lib/smartlog/rules";
import { EVENT_TYPES, type EventType } from "@/lib/types";
import { extractJson, generateText, type AiResult, type ChatMessage } from "./worker";

const proposalSchema = z.object({
  cat: z.string().max(60).nullish(),
  done: z.array(z.string().max(20)).max(6).default([]),
  not_done: z.array(z.string().max(20)).max(6).default([]),
  concern: z.string().max(160).nullish(),
});
export type LlmProposal = z.infer<typeof proposalSchema>;

/** Loose lexical evidence the model's claim must have. Deliberately broader than the rule cues. */
const EVIDENCE: Record<EventType, RegExp> = {
  fed: /\b(fed|feed\w*|food|ate|eat\w*|meal|kibble\w*|biscuit\w*|treat\w*|snack\w*|can|cans|tin|tins|pouch\w*|sachet\w*|scoop\w*|breakfast|lunch|dinner|supper|munch\w*|gobbl\w*|scoff\w*|nibbl\w*|tuna|chicken|fish|bowl)\b/,
  water: /\b(water\w*|drink\w*|drank|bowl)\b/,
  groomed: /\b(groom\w*|brush\w*|comb\w*|haircut|trim\w*|shav\w*|nails?|mats?|fur|clip\w*|bath\w*|wash\w*|wip\w*|clean\w*)\b/,
  seen: /\b(saw|see|seen|spott\w*|sight\w*|notic\w*|watch\w*|there|came|waiting|sitting|sleeping|lying|walk\w*|ran|hello|visit\w*|appear\w*|around|hanging)\b/,
  vet: /\b(vet|vets|veterinar\w*|clinic|check-?up|vaccin\w*|jab|steril\w*|neuter\w*|spay\w*|doctor|treatment|medicine|medicat\w*)\b/,
};

const SYSTEM = `You extract what a neighbour ALREADY DID for a community cat from one short message.
Reply with one JSON object only: {"cat": string or null, "done": [...], "not_done": [...], "concern": string or null}
Allowed actions: "fed", "water", "groomed", "seen", "vet".
- "done": actions the writer says they completed.
- "not_done": actions that are negated, planned, possible, or someone else's.
- "concern": the writer's own words about the cat's health or behaviour, copied exactly, or null.
Never guess. If unsure, leave it out.`;

const SHOTS: [string, string][] = [
  ["Topped up Kopi's bowl with kibble, he looked fine", '{"cat":"Kopi","done":["fed","seen"],"not_done":[],"concern":null}'],
  ["I didn't feed Mochi today", '{"cat":"Mochi","done":[],"not_done":["fed"],"concern":null}'],
  ["might brush Ginger tomorrow, saw her sneezing a lot", '{"cat":"Ginger","done":["seen"],"not_done":["groomed"],"concern":"sneezing a lot"}'],
];

export function buildMessages(text: string, cats: CatRef[]): ChatMessage[] {
  const names = cats.slice(0, 40).map((c) => c.name).join(", ");
  const messages: ChatMessage[] = [{ role: "system", content: `${SYSTEM}\nCats here: ${names}.` }];
  for (const [u, a] of SHOTS) messages.push({ role: "user", content: u }, { role: "assistant", content: a });
  messages.push({ role: "user", content: text.slice(0, 400) });
  return messages;
}

export interface Assist {
  /** suggestions the rules did not make, already cross-checked; always support = "inferred" */
  suggestions: ParsedAction[];
  concern: string | null;
  /** how many model claims were dropped by the cross-check */
  dropped: number;
  agreed: boolean;
}

/** Parse and cross-check model output. Returns null when the output is not usable at all. */
export function crossCheck(raw: string, text: string, rules: ParsedLog): Assist | null {
  const parsed = proposalSchema.safeParse(extractJson(raw));
  if (!parsed.success) return null;
  const p = parsed.data;
  const norm = normalise(text);
  const blocked = new Set(rules.rejected.map((r) => r.type));
  const have = new Set(rules.actions.map((a) => a.type));
  const notDone = new Set(p.not_done);
  const suggestions: ParsedAction[] = [];
  let dropped = 0;
  for (const t of new Set(p.done)) {
    if (!(EVENT_TYPES as readonly string[]).includes(t)) { dropped++; continue; }
    const type = t as EventType;
    if (have.has(type)) continue;
    // the deterministic guard wins: negated / planned / hearsay actions stay out, whatever the model says
    if (blocked.has(type) || notDone.has(t) || !EVIDENCE[type].test(norm)) { dropped++; continue; }
    // "seen" is recorded through the "I saw the cat" choice, not as an extra action row
    if (type === "seen" && rules.directlySeen !== null) continue;
    suggestions.push({ type, detail: null, amount: null, unit: null, support: "inferred", evidence: "suggested by the local model" });
  }
  let concern: string | null = null;
  if (p.concern && !rules.concern) {
    const c = normalise(p.concern).replace(/[.!]+$/, "");
    // must be the writer's own words, and not a negated statement
    if (c.length >= 4 && norm.includes(c) && !/\b(no longer|not|stopped|better now|healed|recovered)\b/.test(c) && !/\?\s*$/.test(text.trim())) concern = c;
    else dropped++;
  }
  return { suggestions, concern, dropped, agreed: suggestions.length === 0 && !concern };
}

export async function assist(text: string, cats: CatRef[], rules: ParsedLog, timeoutMs = 20_000): Promise<{ run: AiResult<{ text: string }>; assist: Assist | null }> {
  const run = await generateText(buildMessages(text, cats), { maxTokens: 70, timeoutMs });
  if (!run.ok) return { run, assist: null };
  return { run, assist: crossCheck(run.data.text, text, rules) };
}

/** Model-only interpretation, used by the evaluation to compare against rules and hybrid. Not used in the app. */
export function modelOnly(raw: string): { actions: EventType[]; cat: string | null; concern: boolean } | null {
  const parsed = proposalSchema.safeParse(extractJson(raw));
  if (!parsed.success) return null;
  return {
    actions: [...new Set(parsed.data.done)].filter((t): t is EventType => (EVENT_TYPES as readonly string[]).includes(t)),
    cat: parsed.data.cat ?? null,
    concern: !!parsed.data.concern,
  };
}
