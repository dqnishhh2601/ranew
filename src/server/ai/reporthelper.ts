// Report helper: offers a calmer, factual wording of what the reporter wrote. It runs only when the reporter
// asks, on the local model (nothing leaves this server), and can only rephrase: a draft that adds any word
// the reporter did not use is discarded. The original is always kept alongside whatever they approve.
import { grounded, sentences, stems } from "@/lib/grounding";
import { generateText, type AiFailure } from "./worker";

export interface HelperDraft {
  source: "ai" | "template";
  fallback: AiFailure | "rejected" | "too_short" | null;
  text: string;
  /** words in the original that read as judgement or guesswork rather than observation */
  flagged: string[];
  model: string | null;
}

const JUDGEMENT = /\b(evil|monster|psycho\w*|sick|disgusting|horrible|awful|terrible|scum|idiot\w*|stupid|crazy|heartless|vile|wicked|obviously|clearly|definitely|surely|must have|no doubt|always|typical\w*|deserve\w*|should be (?:arrested|jailed|punished)|i bet|probably on purpose|animal abuser)\b/gi;
const HELPER_GLUE = new Set("i saw observed noticed watched heard appeared seemed person someone man woman child people did then after before during while around about approximately roughly once twice several times again later earlier same happened happening occurred was were been being do does could would unclear unknown unsure whether report reporting concern concerned worried what where when who how did not cannot".split(" "));

export function flaggedWords(text: string): string[] {
  return [...new Set((text.match(JUDGEMENT) ?? []).map((w) => w.toLowerCase()))];
}

/** Deterministic fallback: the reporter's own sentences with judgement words removed, nothing added. */
export function templateNeutral(original: string): string {
  const out = sentences(original.trim())
    .map((s) => s.replace(JUDGEMENT, "").replace(/\s{2,}/g, " ").replace(/\s+([,.!?])/g, "$1").replace(/!+/g, ".").trim())
    .filter((s) => s.replace(/[^\p{L}]/gu, "").length > 3);
  return out.join(" ").replace(/\s+/g, " ").trim();
}

export function validateNeutral(draft: string, original: string): { ok: boolean; reasons: string[]; words: string[] } {
  const reasons: string[] = [];
  const d = draft.trim();
  if (d.length < Math.min(40, original.length * 0.4) || d.length > original.length * 1.4 + 60) reasons.push("length");
  if (flaggedWords(d).length) reasons.push("judgement_words");
  const g = grounded(d, stems(original), HELPER_GLUE);
  if (!g.ok) reasons.push("added_words");
  // numbers (times, counts) must survive: dropping "3" from "3 kittens" would change the report
  const nums = original.match(/\d+/g) ?? [];
  if (nums.some((n) => !d.includes(n))) reasons.push("dropped_numbers");
  return { ok: reasons.length === 0, reasons, words: g.unsupported };
}

export async function neutralDraft(original: string, timeoutMs = 30_000): Promise<{ draft: HelperDraft; ms: number }> {
  const flagged = flaggedWords(original);
  const fallback = (why: HelperDraft["fallback"]): HelperDraft => ({ source: "template", fallback: why, text: templateNeutral(original) || original.trim(), flagged, model: null });
  if (original.trim().length < 30) return { draft: fallback("too_short"), ms: 0 };
  const run = await generateText(
    [
      {
        role: "system",
        content: `Rewrite the report as a calm, factual, first-person observation.
Keep every fact, time and number. Use only the writer's own words where possible.
Remove insults, guesses about motive and demands for punishment. Do not add anything new. Plain text only.`,
      },
      { role: "user", content: "That horrible man from upstairs obviously hates cats, I saw him kick the grey cat twice at about 7pm, he should be arrested!!" },
      { role: "assistant", content: "At about 7pm I saw a man kick the grey cat twice." },
      { role: "user", content: original.slice(0, 1200) },
    ],
    { maxTokens: Math.min(220, Math.ceil(original.length / 3) + 40), timeoutMs },
  );
  if (!run.ok) return { draft: fallback(run.reason), ms: run.ms };
  const text = run.data.text.replace(/^["“]|["”]$/g, "").replace(/\s+/g, " ").trim();
  const v = validateNeutral(text, original);
  if (!v.ok) return { draft: fallback("rejected"), ms: run.ms };
  return { draft: { source: "ai", fallback: null, text, flagged, model: run.model }, ms: run.ms };
}
